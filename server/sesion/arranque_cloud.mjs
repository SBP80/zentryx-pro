// V1001 - Acceso privado al perfil de sesión, exclusivo Preview de Pruebas.
// No publica una ruta, no concede permisos ni modifica el inicio de sesión existente.
import {REF_PRUEBAS,crearAuthPruebas} from "../fichaje/arranque_cloud.mjs";
import {crearLecturasIdentidad} from "../informes/identidad.mjs";
import {crearPerfilSesion,Q_PRIVACIDAD} from "./perfil.mjs";
export const ZX_VERSION="1001";
export const RUTA="/api/sesion/perfil";
const HOST="aws-1-eu-north-1.pooler.supabase.com",ROL="zx_sesion_prueba";
export const Q_ROL="select current_user::text as rol,current_database() as base,rolcanlogin as login,\n not(rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication) as limitado,\n not has_schema_privilege(current_user,'public','CREATE') and not has_schema_privilege(current_user,'zx_fichaje_privado','CREATE') as sin_ddl,\n has_function_privilege(current_user,'zx_fichaje_privado.sesion_vigente(uuid,uuid)','EXECUTE') as sesiones,\n not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','zx_fichaje_privado','auth','storage') and c.relkind in ('r','p','v','m','f') and (\n has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')\n or ((n.nspname<>'public' or c.relname not in ('usuarios','config_empresa')) and (has_table_privilege(current_user,c.oid,'SELECT') or has_any_column_privilege(current_user,c.oid,'SELECT')))\n )) as solo_perfil,\n not has_table_privilege(current_user,'public.usuarios','SELECT') and not has_table_privilege(current_user,'public.config_empresa','SELECT')\n and not exists(select 1 from pg_attribute a where a.attnum>0 and not a.attisdropped and (\n (a.attrelid='public.usuarios'::regclass and a.attname not in ('id','empresa_id','usuario','nombre','rol','permisos','activo','estado'))\n or (a.attrelid='public.config_empresa'::regclass and a.attname not in ('empresa_id','modulos'))\n ) and has_column_privilege(current_user,a.attrelid,a.attnum,'SELECT')) as columnas_limitadas\n from pg_roles where rolname=current_user";
const error=()=>Error("Servidor de sesión de pruebas no disponible");
export function configurarSesionCloud(env={}){
 const activo=env.ZX_SESION_CLOUD_ACTIVA;
 if(activo===undefined||activo==="0")return null;
 if(activo!=="1"||env.VERCEL_ENV!=="preview"||env.ZX_FICHAJE_PRUEBAS_REF!==REF_PRUEBAS||env.ZX_FICHAJE_DB_HOST!==HOST)throw error();
 const publica=env.ZX_FICHAJE_AUTH_PUBLICA,password=env.ZX_SESION_DB_LECTURA,ca=env.ZX_FICHAJE_DB_CA;
 if(typeof publica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publica)||typeof password!=="string"||password.length<32||password.length>256||/\s/.test(password)||[env.ZX_FICHAJE_DB_LECTURA,env.ZX_FICHAJE_DB_ESCRITURA,env.ZX_FICHAJE_DB_CIERRE,env.ZX_FICHAJE_DB_IMPORTACION].includes(password))throw error();
 if(ca!==undefined&&(typeof ca!=="string"||!ca.includes("-----BEGIN CERTIFICATE-----")))throw error();
 return {authUrl:"https://"+REF_PRUEBAS+".supabase.co",publica,pool:{host:HOST,port:5432,database:"postgres",user:ROL+"."+REF_PRUEBAS,password,ssl:{rejectUnauthorized:true,...(ca?{ca}:{})},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:8000,query_timeout:15000,application_name:"zx-sesion-pruebas"}};
}
export function crearApiPerfilSesion({leerPerfil}={}){
 const responder=(status,datos)=>new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Authorization"}});
 const fallo=(s,codigo)=>responder(s,{ok:false,codigo});
 return async function atender(req){
  const u=new URL(req.url);
  if(u.pathname!==RUTA||u.search)return fallo(404,"ZX_RUTA_INVALIDA");
  if(req.method!=="GET")return fallo(405,"ZX_METODO_INVALIDO");
  const origen=req.headers.get("origin");
  if(origen!==null&&origen!==u.origin)return fallo(403,"ZX_ORIGEN_INVALIDO");
  const credencial=req.headers.get("authorization");
  if(typeof credencial!=="string"||credencial.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credencial))return fallo(401,"ZX_SESION_INVALIDA");
  if(typeof leerPerfil!=="function")return fallo(503,"ZX_SESION_DESACTIVADA");
  try{
   const p=await leerPerfil(credencial);
   if(!p||typeof p!=="object"||Array.isArray(p))return fallo(403,"ZX_ACCESO_DENEGADO");
   return responder(200,{ok:true,datos:p});
  }catch(_){return fallo(503,"ZX_SERVICIO_NO_DISPONIBLE");}
 };
}
export async function crearServidorSesionCloud({env={},crearPool,fetchFn=globalThis.fetch}={}){
 const cfg=configurarSesionCloud(env);
 if(!cfg)return Object.freeze({atender:crearApiPerfilSesion(),cerrarPools:async()=>{}});
 if(typeof crearPool!=="function")throw error();
 let pool;
 const cerrarPools=async()=>{if(typeof pool?.end==="function")await pool.end();};
 try{
  pool=crearPool(cfg.pool);
  if(typeof pool?.query!=="function"||typeof pool?.end!=="function")throw error();
  const r=await pool.query(Q_ROL),x=r.rows?.[0];
  if(r.rows?.length!==1||x.rol!==ROL||x.base!=="postgres"||x.login!==true||x.limitado!==true||x.sin_ddl!==true||x.sesiones!==true||x.solo_perfil!==true||x.columnas_limitadas!==true)throw error();
  const p=await pool.query(Q_PRIVACIDAD);
  if(p.rows?.length!==1||p.rows[0].total!==4||p.rows[0].cerradas!==true)throw error();
  const auth=crearAuthPruebas({authUrl:cfg.authUrl,publica:cfg.publica,fetchFn});
  const leerPerfil=crearPerfilSesion({habilitado:true,pool,auth,issuer:cfg.authUrl+"/auth/v1",...crearLecturasIdentidad(pool,{sesionesPrivadas:true})});
  return Object.freeze({atender:crearApiPerfilSesion({leerPerfil}),cerrarPools});
 }catch(_){try{await cerrarPools()}catch(_){}throw error();}
}
