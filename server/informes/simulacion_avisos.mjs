// Zentryx PRO - Simulador de avisos piloto V1. Exclusivamente lecturas.
// No importa emisor, almacén de reservas ni claves VAPID.
import {crearFuentesLaboralesAvisos} from "./fuentes_laborales.mjs";
import {evaluarAvisosDoble} from "./avisos.mjs";
import {timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";

const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const consulta="select s.propietario::text as propietario,s.usuario_id::text as usuario_id,s.empresa_id from zx_avisos_privado.suscripciones s join auth.users a on a.id=s.propietario join public.usuarios u on u.id=s.usuario_id and u.empresa_id=s.empresa_id where s.activa and s.vence_en>clock_timestamp() and encode(sha256(convert_to(s.endpoint,'UTF8')),'hex')=$1 and a.role='authenticated' and a.is_anonymous=false and a.deleted_at is null and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until<=clock_timestamp()) and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb and a.raw_app_meta_data->>'zentryx_usuario_id'=s.usuario_id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=s.empresa_id and u.activo and lower(u.estado)='activo' and lower(u.rol)='administrador' limit 2";
export function crearSimuladorAvisos({pool,reloj=Date.now}){
 if(typeof pool?.query!=="function"||typeof pool?.connect!=="function"||typeof reloj!=="function")throw Error("Simulador no configurado.");
 const fuentes=crearFuentesLaboralesAvisos(pool,{reloj});
 return Object.freeze({async ejecutar(huella){
  if(!hex(huella))throw Error("Destino piloto no válido.");
  const r=await pool.query(consulta,[huella]);
  if(!Array.isArray(r.rows)||r.rows.length!==1)return {estado:"destino_no_disponible",avisos:[]};
  const p={...r.rows[0],verificado:true};
  if(!uuid(p.propietario)||!uuid(p.usuario_id)||typeof p.empresa_id!=="string"||!p.empresa_id)return {estado:"destino_no_disponible",avisos:[]};
  const datos=await fuentes.leerContexto(p,{ahora:new Date(reloj()).toISOString()});
  const t=reloj(),leido=Date.parse(datos?.leido_en);
  if(!datos||datos.verificado!==true||datos.activo!==true||!Number.isFinite(leido)||leido>t||t-leido>30000)return {estado:"lectura_no_disponible",avisos:[]};
  // Solo simulación: no se persiste ni se cambia el interruptor de la empresa.
  // Los cuatro horarios deben proceder de la configuración personal real.
  const h=datos.horario;
  const preferencias={habilitado:true,avisar_comida:true,inicio_comida:null,fin_comida:null,avisar_normales:false,avisar_extras:false,margen_min:5};
  const a=evaluarAvisosDoble({...datos,ahora:new Date(t).toISOString(),preferencias,enviados:[]});
  // No devolver identidad, huella, fichajes, ubicación ni datos del dispositivo.
  return {estado:"simulado",avisos:a.map(x=>({tipo:x.tipo,intento:x.intento})),horario_completo:[h.entrada,h.salida,h.inicio_comida,h.fin_comida].every(v=>typeof v==="string"&&/^\d{2}:\d{2}$/.test(v))};
 }});
}
const salida=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export function crearEntradaSimulacion({leerConfiguracion,simulador}){
 if(typeof leerConfiguracion!=="function"||typeof simulador?.ejecutar!=="function")throw Error("Entrada no configurada.");
 return async req=>{
  if(req.method!=="POST"||req.headers.has("origin")||new URL(req.url).search)return salida(405,{ok:false});
  const token=req.headers.get("x-zx-cron-token");
  if(!hex(token))return salida(401,{ok:false});
  try{
   const cfg=await leerConfiguracion();
   if(!hex(cfg?.token)||!hex(cfg?.huella)||!timingSafeEqual(Buffer.from(token,"hex"),Buffer.from(cfg.token,"hex")))return salida(401,{ok:false});
   const r=await simulador.ejecutar(cfg.huella);
   return salida(200,{ok:true,version:1,modo:"simulacion",...r});
  }catch(_){return salida(503,{ok:false,modo:"simulacion"});}
 };
}
