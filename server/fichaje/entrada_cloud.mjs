// V1001 - Entrada web del entorno Cloud, cerrada por defecto.
// No inicia conexiones si la publicación no es preview o falta la activación explícita.
import {REF_PRUEBAS} from "./arranque_cloud.mjs";
import {crearComprobacionCloud} from "./salud_cloud.mjs";
export const ZX_VERSION="1001";
const ruta="/api/fichaje/continuacion";
const responder=(status,codigo)=>new Response(JSON.stringify({ok:false,entorno:"pruebas",codigo}),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
const tokenValido=v=>typeof v==="string"&&v.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
export function crearEntradaCloud({env={},arrancar}={}){
 if(typeof arrancar!=="function")throw Error("Entrada Cloud sin configurar");
 const activo=env.VERCEL_ENV==="preview"&&env.ZX_FICHAJE_CLOUD_ACTIVO==="1"&&env.ZX_FICHAJE_PRUEBAS_REF===REF_PRUEBAS&&env.ZX_FICHAJE_DB_HOST==="aws-1-eu-north-1.pooler.supabase.com";
 const salud=crearComprobacionCloud({arrancar});
 return async function atender(req){
  const u=new URL(req.url);
  if(u.search||!["/api/salud",ruta].includes(u.pathname))return responder(404,"ZX_RUTA_INVALIDA");
  if(u.pathname==="/api/salud"){
   if(req.method!=="GET")return responder(405,"ZX_METODO_INVALIDO");
   return activo?salud(req):responder(503,"ZX_CLOUD_DESACTIVADO");
  }
  if(req.method!=="POST")return responder(405,"ZX_METODO_INVALIDO");
  const origen=req.headers.get("origin");
  if(origen!==null&&origen!==u.origin)return responder(403,"ZX_ORIGEN_INVALIDO");
  if(!tokenValido(req.headers.get("authorization")))return responder(401,"ZX_SESION_INVALIDA");
  if(!activo)return responder(503,"ZX_CLOUD_DESACTIVADO");
  let s;
  try{s=await arrancar();return await s.atender(req);}
  catch(_){return responder(503,"ZX_SERVICIO_NO_DISPONIBLE");}
  finally{if(s)try{await s.cerrarPools();}catch(_){}}
 };
}
