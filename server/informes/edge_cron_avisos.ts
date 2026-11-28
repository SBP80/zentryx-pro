// Zentryx PRO - Edge Function cron avisos V1. Solo piloto, desactivada hasta autorización privada.
import postgres from "npm:postgres@3.4.7";
import webpush from "npm:web-push@3.6.7";
import {crearEntradaCronAvisos} from "./entrada_cron_avisos.mjs";
import {crearRuntimeAvisos} from "./runtime_avisos.mjs";
import {validarPar} from "./claves_vapid.mjs";
const url=Deno.env.get("SUPABASE_DB_URL");
const db=url?postgres(url,{prepare:false,max:2,connect_timeout:5,idle_timeout:10,connection:{statement_timeout:5000}}):null;
const pool={
 async query(sql:string,params:unknown[]=[]){
  if(!db)throw Error("DB no disponible");
  const rows=await db.unsafe(sql,params as never[]);
  return {rows:Array.from(rows),rowCount:rows.count};
 },
 async connect(){
  if(!db)throw Error("DB no disponible");
  const c=await db.reserve();
  return {async query(sql:string,params:unknown[]=[]){
   const rows=await c.unsafe(sql,params as never[]);
   return {rows:Array.from(rows),rowCount:rows.count};
  },release(){c.release();}};
 }
};
const leerSecret=async(nombre:string)=>{
 const r=await pool.query("select decrypted_secret from vault.decrypted_secrets where name=$1",[nombre]);
 return r.rows.length===1?JSON.parse(String(r.rows[0].decrypted_secret)):null;
};
const seleccionar="select s.propietario::text as propietario,s.usuario_id::text as usuario_id,s.empresa_id,a.email from zx_avisos_privado.suscripciones s join auth.users a on a.id=s.propietario join public.usuarios u on u.id=s.usuario_id and u.empresa_id=s.empresa_id where s.activa and s.vence_en>clock_timestamp() and encode(sha256(convert_to(s.endpoint,'UTF8')),'hex')=$1 and a.role='authenticated' and a.is_anonymous=false and a.deleted_at is null and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until<=clock_timestamp()) and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb and a.raw_app_meta_data->>'zentryx_usuario_id'=s.usuario_id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=s.empresa_id and u.activo and lower(u.estado)='activo' and lower(u.rol)='administrador' limit 2";
const entrada=crearEntradaCronAvisos({
 leerConfiguracion:()=>leerSecret("zx_avisos_cron_envio_v1"),
 async preparar({huella,activo,sigueAutorizado}){
  const r=await pool.query(seleccionar,[huella]);
  if(r.rows.length!==1)return null;
  const p=r.rows[0],piloto={propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id,huella};
  const par=validarPar(await leerSecret("zx_avisos_vapid_v1"));
  const permitir=async()=>{
   if(!await sigueAutorizado())return false;
   const q=await pool.query("select exists(select 1 from zx_avisos_privado.preferencias where empresa_id=$1 and habilitado and avisar_comida and not avisar_normales and not avisar_extras) and not exists(select 1 from zx_avisos_privado.preferencias where habilitado and empresa_id<>$1) and not exists(select 1 from cron.job where jobname='zx-avisos-simulacion-v1' and active) as permitido",[p.empresa_id]);
   return q.rows[0]?.permitido===true;
  };
  if(activo&&!await permitir())return null;
  return crearRuntimeAvisos({pool,webpush,clavePublica:par.publica,clavePrivada:par.privada,contacto:"mailto:"+p.email,piloto,habilitado:activo,maxTrabajadores:1,maxDuracionMs:30000,
   async fetcher(endpoint,init){
    // Releer interruptor privado y preferencias justo antes de salir a Apple.
    if(!await permitir())throw Error("Envio no autorizado");
    const respuesta=await fetch(endpoint,init);
    await respuesta.body?.cancel();
    return respuesta;
   }
  });
 }
});
Deno.serve(entrada);
