// Zentryx PRO - Entrada de servidor para dispositivos V10.
// Registro piloto en dos orígenes HTTPS exactos. Sin envíos programados.
import postgres from "npm:postgres@3.4.7";
import {crearIdentidadInformes,crearLecturasIdentidad} from "./identidad.mjs";
import {crearServicioDispositivos,crearAlmacenDispositivos} from "./dispositivos.mjs";
import {crearApiDispositivos} from "./api_dispositivos.mjs";
import {crearAlmacenClaves} from "./claves_vapid.mjs";

const version="10";
const registroHabilitado=true; // Solo para los orígenes piloto y la cuenta autorizada.
const nombre="zx-avisos-dispositivos";
const proyecto="https://idtaamivqbiuxtjywuux.supabase.co";
const raiz="/functions/v1/"+nombre;
const rutaPermitida=new RegExp("^"+raiz+"/(configuracion|registrar|revocar|estado)$");
const origenConfigurado=Deno.env.get("ZX_AVISOS_ORIGEN")||"https://sbp80.github.io";
const origenPiloto="https://zentryx-registro-semanal-pruebas-ek9g6529w-zx-proyectos-pruebas.vercel.app";
const origenHabitual="https://sbp80.github.io";
function permiteRegistro(origen:string|undefined){return registroHabilitado&&(origen===origenPiloto||origen===origenHabitual);}
function origenValido(v:string){
 try{return new URL(v).origin===v&&new URL(v).protocol==="https:";}catch(_){return false;}
}
function clavesPublicas(){
 const valores:string[]=[];
 try{
  const c=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}");
  for(const v of Object.values(c))if(typeof v==="string"&&v.startsWith("sb_publishable_"))valores.push(v);
 }catch(_){}
 const antigua=Deno.env.get("SUPABASE_ANON_KEY");
 if(antigua)valores.push(antigua);
 return valores;
}
function json(status:number,body:object,origin?:string){
 const h=new Headers({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"});
 if(origin)h.set("Access-Control-Allow-Origin",origin);
 return new Response(JSON.stringify(body),{status,headers:h});
}
const dbUrl=Deno.env.get("SUPABASE_DB_URL");
const db=dbUrl?postgres(dbUrl,{prepare:false,max:1,connect_timeout:5,idle_timeout:10,connection:{statement_timeout:5000}}):null;
const claves=db?crearAlmacenClaves(db):null;
const pool={
 async query(sql:string,params:unknown[]=[]){
  if(!db)throw Error("Conexión no configurada");
  const rows=await db.unsafe(sql,params as never[]);
  return {rows:Array.from(rows),rowCount:rows.count};
 }
};
let cache:{hasta:number,ok:boolean}|null=null;
let comprobacion:Promise<boolean>|null=null;
async function comprobar(){
 if(cache&&cache.hasta>Date.now())return cache.ok;
 if(comprobacion)return comprobacion;
 comprobacion=(async()=>{
  let ok=false;
  try{
   const r=await pool.query("select to_regclass('zx_avisos_privado.preferencias') is not null and to_regclass('zx_avisos_privado.registro') is not null and to_regclass('zx_avisos_privado.suscripciones') is not null and to_regclass('auth.sessions') is not null as listo");
   ok=r.rows[0]?.listo===true;
  }catch(_){}
  cache={hasta:Date.now()+30000,ok};
  return ok;
 })();
 try{return await comprobacion;}finally{comprobacion=null;}
}
Deno.serve(async(req:Request)=>{
 const path=new URL(req.url).pathname;
 // En el runtime de Supabase la ruta puede llegar sin el prefijo functions/v1.
 const normal=path.startsWith(raiz+"/")?path:path.startsWith("/"+nombre+"/")?"/functions/v1"+path:"";
 const accion=normal.match(rutaPermitida)?.[1];
 if(!accion||new URL(req.url).search)return json(404,{ok:false});
 const origin=req.headers.get("origin");
 const origen=origin&&[origenConfigurado,origenPiloto,origenHabitual].includes(origin)&&origenValido(origin)?origin:undefined;
 if(origin&&!origen)return json(403,{ok:false});
 if(req.method==="OPTIONS"){
  if(!origen)return json(403,{ok:false});
  const metodo=accion==="estado"||accion==="configuracion"?"GET":"POST";
  if(req.headers.get("access-control-request-method")!==metodo)return json(403,{ok:false},origen);
  const solicitadas=(req.headers.get("access-control-request-headers")||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(solicitadas.some(x=>!["authorization","apikey","content-type"].includes(x)))return json(403,{ok:false},origen);
  return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":origen,"Access-Control-Allow-Methods":metodo,"Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Max-Age":"300","Vary":"Origin, Access-Control-Request-Method, Access-Control-Request-Headers"}});

 }
 if(accion==="estado"){
  // La clave pública solo permite consultar este indicador sin datos de usuarios.
  const key=req.headers.get("apikey");
  if(req.method!=="GET")return json(405,{ok:false},origen);
  if(!key||!clavesPublicas().includes(key))return json(401,{ok:false},origen);
  const listo=await comprobar();
  let clavesListas=false,registroListo=false;
  try{const par=await claves?.estado();clavesListas=par?.lista===true;
   if(par?.lista){const noAuth=async()=>null;const servicio=crearServicioDispositivos({autenticar:noAuth,almacen:crearAlmacenDispositivos(pool),clavePublica:par.publica,habilitado:false});crearApiDispositivos({origen:origenPiloto,autenticar:noAuth,servicio});registroListo=true;}
  }catch(_){console.warn("ZX estado: inicializacion del servicio de dispositivos fallida");}
  return json(listo?200:503,{ok:listo,version,registro_habilitado:permiteRegistro(origen),claves_listas:clavesListas,registro_listo:registroListo},origen);
 }
 // Solo los dos orígenes exactos; sin origen o con otro origen se deniega.
 if(!permiteRegistro(origen))return json(503,{ok:false,mensaje:"Registro de dispositivos pendiente de autorización."},origen);
 // Código de conexión preparado para un piloto posterior. No permite identidad de
 // entrada ni URL de base de datos enviada por el navegador.
 if(!origen||!claves||!db)return json(503,{ok:false},origen);
 const cred=req.headers.get("authorization")||"";
 if(cred.length>16384||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(cred))return json(401,{ok:false,mensaje:"Necesitas iniciar sesión de forma segura."},origen);
 try{
  const key=clavesPublicas()[0];
  if(!key)return json(503,{ok:false},origen);
  const lecturas=crearLecturasIdentidad(pool);
  const verificar=crearIdentidadInformes({
   issuer:proyecto+"/auth/v1",...lecturas,
   auth:{async getUser(jwt:string){
    const r=await fetch(proyecto+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+jwt},redirect:"error",signal:AbortSignal.timeout(8000)});
    return r.ok?{data:{user:await r.json()},error:null}:{data:{user:null},error:true};
   }}
  });
  const autenticar=async(cred:string)=>{
   const p=await verificar(cred);
   if(!p)return null;
   // Permiso piloto asignado únicamente por administración, nunca por el cliente.
   const r=await pool.query("select exists(select 1 from auth.users a join public.usuarios u on a.raw_app_meta_data->>'zentryx_usuario_id'=u.id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=u.empresa_id where a.id=$1::uuid and u.id=$2::uuid and u.empresa_id=$3 and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb and a.deleted_at is null and a.email_confirmed_at is not null and u.activo and lower(u.estado)='activo' and lower(u.rol)='administrador') and (select count(*) from auth.users where raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb)=1 as permitido",[p.propietario,p.usuario_id,p.empresa_id]);
   return r.rows?.[0]?.permitido===true?p:null;
  };
  let p;
  try{p=await autenticar(cred);}catch(_){console.warn("ZX piloto: comprobacion de identidad fallida");return json(503,{ok:false,mensaje:"No se pudo comprobar la identidad."},origen);}
  if(!p)return json(401,{ok:false,mensaje:"Sesión no autorizada."},origen);
  const par=await claves.estado();
  if(!par.lista)return json(503,{ok:false},origen);
  const servicio=crearServicioDispositivos({autenticar,almacen:crearAlmacenDispositivos(pool),clavePublica:par.publica,habilitado:true});
  const api=crearApiDispositivos({origen,autenticar,servicio,habilitado:true});
  const h=new Headers(req.headers);
  h.delete("sec-fetch-site");
  const destino=new Request(origen+"/api/avisos/dispositivos/"+accion,{method:req.method,headers:h,...(req.method==="POST"?{body:req.body}:{})});
  const r=await api(destino);
  const salida=new Headers(r.headers);salida.set("Access-Control-Allow-Origin",origen);salida.set("Vary","Origin");
  return new Response(r.body,{status:r.status,headers:salida});
 }catch(_){console.warn("ZX piloto: inicializacion o adaptacion de la solicitud fallida");return json(503,{ok:false,mensaje:"Servicio no disponible."},origen);}
});
