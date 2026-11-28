// V1001 - Composición del servidor Cloud EXCLUSIVO de Zentryx PRO Pruebas.
// No despliega ni abre una ruta por sí solo. No acepta configuración del navegador.
// No utiliza credenciales postgres, service_role ni roles de producción.
import {crearIdentidadFichaje,crearLecturasIdentidad} from "../informes/identidad.mjs";
import {crearAutorizacionFichaje} from "./autorizar.mjs";
import {crearLecturaCierreFichaje} from "./lectura_cierre.mjs";
import {crearInsercionContinuacionFichaje} from "./insertar_continuacion.mjs";
import {crearCierreContinuacionFichaje} from "./cerrar_continuacion.mjs";
import {crearApiContinuacionFichaje} from "./api_continuacion.mjs";
export const ZX_VERSION="1001";
export const REF_PRUEBAS="vgjojudvojnhmnmmlhnz";
const ROLES=Object.freeze({
 lectura:"zx_fichaje_prueba",escritura:"zx_fichaje_escritura_prueba",cierre:"zx_fichaje_cierre_prueba"
});
const error=()=>Error("Configuración del servidor de pruebas no válida");
export function configurarFichajePruebas(env={}){
 if(env.ZX_FICHAJE_PRUEBAS_REF!==REF_PRUEBAS)throw error();
 const host=env.ZX_FICHAJE_DB_HOST,publica=env.ZX_FICHAJE_AUTH_PUBLICA;
 if(typeof host!=="string"||!/^aws-\d+-eu-north-1\.pooler\.supabase\.com$/.test(host))throw error();
 if(typeof publica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publica))throw error();
 const passwords=[env.ZX_FICHAJE_DB_LECTURA,env.ZX_FICHAJE_DB_ESCRITURA,env.ZX_FICHAJE_DB_CIERRE];
 if(passwords.some(p=>typeof p!=="string"||p.length<32||p.length>256||/\s/.test(p))||new Set(passwords).size!==3)throw error();
 const ca=env.ZX_FICHAJE_DB_CA;
 if(ca!==undefined&&(typeof ca!=="string"||!ca.includes("-----BEGIN CERTIFICATE-----")))throw error();
 const base={host,port:5432,database:"postgres",ssl:{rejectUnauthorized:true,...(ca?{ca}:{})},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:8000,query_timeout:15000};
 return {authUrl:"https://"+REF_PRUEBAS+".supabase.co",publica,pools:Object.fromEntries(Object.entries(ROLES).map(([k,rol],i)=>[k,{...base,user:rol+"."+REF_PRUEBAS,password:passwords[i],application_name:"zx-fichaje-pruebas-"+k}]))};
}
export function crearAuthPruebas({authUrl,publica,fetchFn=globalThis.fetch}={}){
 if(authUrl!=="https://"+REF_PRUEBAS+".supabase.co"||typeof publica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publica)||typeof fetchFn!=="function")throw error();
 return Object.freeze({async getUser(jwt){
  const rechazo=()=>({data:{user:null},error:Error("Sesión no verificada")});
  if(typeof jwt!=="string"||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt))return rechazo();
  try{
   const r=await fetchFn(authUrl+"/auth/v1/user",{method:"GET",headers:{apikey:publica,Authorization:"Bearer "+jwt},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
   if(!r.ok)return rechazo();
   const user=await r.json();return user&&typeof user==="object"&&!Array.isArray(user)?{data:{user},error:null}:rechazo();
  }catch(_){return rechazo();}
 }});
}
export async function crearServidorFichajePruebas({env,crearPool,fetchFn=globalThis.fetch}={}){
 if(typeof crearPool!=="function")throw error();
 const cfg=configurarFichajePruebas(env),pools={};
 const cerrarPools=()=>Promise.allSettled(Object.values(pools).map(p=>p.end()));
 try{
  for(const [k,opciones] of Object.entries(cfg.pools)){
   const pool=crearPool(opciones);pools[k]=pool;
   if(typeof pool?.query!=="function"||typeof pool?.connect!=="function"||typeof pool?.end!=="function")throw error();
   // Nunca recurrir a postgres ni a un rol distinto si falla la conexión.
   const r=await pool.query("select current_user as rol,current_database() as base,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls from pg_catalog.pg_roles where rolname=current_user");
   const x=r.rows?.[0];
   if(x?.rol!==ROLES[k]||x.base!=="postgres"||x.rolsuper!==false||x.rolcreaterole!==false||x.rolcreatedb!==false||x.rolbypassrls!==false)throw error();
  }
  const auth=crearAuthPruebas({...cfg,fetchFn});
  const autenticar=crearIdentidadFichaje({issuer:cfg.authUrl+"/auth/v1",auth,...crearLecturasIdentidad(pools.lectura,{sesionesPrivadas:true}),autorizarFichaje:crearAutorizacionFichaje(pools.lectura)});
  const atender=crearApiContinuacionFichaje({leer:crearLecturaCierreFichaje({pool:pools.lectura,autenticar}),insertar:crearInsercionContinuacionFichaje({pool:pools.escritura,autenticar}),cerrar:crearCierreContinuacionFichaje({pool:pools.cierre,autenticar,zonaHoraria:"Europe/Madrid"})});
  return Object.freeze({atender,cerrarPools});
 }catch(_){await cerrarPools();throw error();}
}
