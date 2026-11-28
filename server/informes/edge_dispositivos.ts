// Zentryx PRO - Entrada de servidor para dispositivos V4.
// Publicación inicial: comprobación de conexión real, sin altas ni envíos.
// Para autorizar un piloto habrá que revisar y publicar una versión posterior.
import postgres from "npm:postgres@3.4.7";
import {crearIdentidadInformes,crearLecturasIdentidad} from "./identidad.mjs";
import {crearServicioDispositivos,crearAlmacenDispositivos} from "./dispositivos.mjs";
import {crearApiDispositivos} from "./api_dispositivos.mjs";
import {crearAlmacenClaves} from "./claves_vapid.mjs";

const version="4";
const registroHabilitado=false;
const nombre="zx-avisos-dispositivos";
const proyecto="https://idtaamivqbiuxtjywuux.supabase.co";
const raiz="/functions/v1/"+nombre;
const rutaPermitida=new RegExp("^"+raiz+"/(configuracion|registrar|revocar|estado|preparar-claves)$");
const origenConfigurado=Deno.env.get("ZX_AVISOS_ORIGEN")||"https://sbp80.github.io";
const piloto=Deno.env.get("ZX_AVISOS_PILOTO_AUTH_ID")||"";
const prepararClaves=true; // Solo durante la instalación inicial.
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
 const origen=origenValido(origenConfigurado)&&origin===origenConfigurado?origenConfigurado:undefined;
 if(origin&&!origen)return json(403,{ok:false});
 if(accion==="preparar-claves"){
  // Operación de instalación idempotente, sin aceptar datos ni devolver claves.
  if(!prepararClaves||origin||req.method!=="POST"||!clavesPublicas().includes(req.headers.get("apikey")||""))return json(403,{ok:false});
  if(req.headers.get("content-length")&&!/^0+$/.test(req.headers.get("content-length")!))return json(403,{ok:false});
  if(req.body){
   const lector=req.body.getReader();
   try{const x=await lector.read();if(!x.done){await lector.cancel();return json(403,{ok:false});}}
   finally{lector.releaseLock();}
  }
  try{const r=await claves?.preparar();return json(r?.lista?200:503,{ok:r?.lista===true,version});}catch(_){return json(503,{ok:false,version});}
 }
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
  let clavesListas=false;
  try{clavesListas=(await claves?.estado())?.lista===true;}catch(_){}
  return json(listo?200:503,{ok:listo,version,registro_habilitado:false,claves_listas:clavesListas},origen);
 }
 // Bloqueo deliberado en V1. No se toca Auth ni se escribe en la base.
 if(!registroHabilitado)return json(503,{ok:false,mensaje:"Registro de dispositivos pendiente de autorización."},origen);
 // Código de conexión preparado para un piloto posterior. No permite identidad de
 // entrada ni URL de base de datos enviada por el navegador.
 if(!origen||!piloto||!claves||!db)return json(503,{ok:false},origen);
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
   return p?.propietario===piloto?p:null;
  };
  const par=await claves.estado();
  if(!par.lista)return json(503,{ok:false},origen);
  const servicio=crearServicioDispositivos({autenticar,almacen:crearAlmacenDispositivos(pool),clavePublica:par.publica,habilitado:true});
  const api=crearApiDispositivos({origen,autenticar,servicio,habilitado:true});
  const h=new Headers(req.headers);
  h.delete("sec-fetch-site");
  const destino=new Request(origen+"/api/avisos/dispositivos/"+accion,{method:req.method,headers:h,body:req.body});
  const r=await api(destino);
  const salida=new Headers(r.headers);salida.set("Access-Control-Allow-Origin",origen);salida.set("Vary","Origin");
  return new Response(r.body,{status:r.status,headers:salida});
 }catch(_){return json(503,{ok:false,mensaje:"Servicio no disponible."},origen);}
});
