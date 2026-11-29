// V1001 - Entrada privada de perfil e importación; no modifica la ruta de continuación.
// Preview de Pruebas exclusivamente. No crea conexiones si la solicitud está desactivada.
// Las rutas requieren sus propias activaciones y la autorización interna de cada servicio.
import {REF_PRUEBAS} from "./arranque_cloud.mjs";
import {RUTA as PERFIL} from "../sesion/arranque_cloud.mjs";
import {RUTA as IMPORTACION} from "./api_importacion_local.mjs";
export const ZX_VERSION="1001";
export function seleccionarServicio({env={},ruta,metodo,consulta,origen,origenServidor,credencial}={}){
 const fallo=(status,codigo)=>({status,codigo});
 if(consulta||![PERFIL,IMPORTACION].includes(ruta))return fallo(404,"ZX_RUTA_INVALIDA");
 if(metodo!==(ruta===PERFIL?"GET":"POST"))return fallo(405,"ZX_METODO_INVALIDO");
 if(origen!==null&&origen!==origenServidor)return fallo(403,"ZX_ORIGEN_INVALIDO");
 if(typeof credencial!=="string"||credencial.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credencial))return fallo(401,"ZX_SESION_INVALIDA");
 if(env.VERCEL_ENV!=="preview"||env.ZX_FICHAJE_PRUEBAS_REF!==REF_PRUEBAS||env.ZX_FICHAJE_DB_HOST!=="aws-1-eu-north-1.pooler.supabase.com")return fallo(503,"ZX_CLOUD_DESACTIVADO");
 if(ruta===PERFIL&&env.ZX_SESION_CLOUD_ACTIVA==="1")return {servicio:"perfil"};
 if(ruta===IMPORTACION&&env.ZX_FICHAJE_IMPORTACION_REVISION==="1")return {servicio:"importacion"};
 return fallo(503,"ZX_CLOUD_DESACTIVADO");
}
export function crearEntradaPrivadaCloud({env={},arrancarPerfil,arrancarImportacion}={}){
 const configuracion=Object.freeze({...env});
 const fallo=(status,codigo)=>new Response(JSON.stringify({ok:false,codigo}),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Authorization"}});
 return async function atender(req){
  const u=new URL(req.url);
  const x=seleccionarServicio({env:configuracion,ruta:u.pathname,metodo:req.method,consulta:u.search,origen:req.headers.get("origin"),origenServidor:u.origin,credencial:req.headers.get("authorization")});
  if(!x.servicio)return fallo(x.status,x.codigo);
  const arrancar=x.servicio==="perfil"?arrancarPerfil:arrancarImportacion;
  if(typeof arrancar!=="function")return fallo(503,"ZX_SERVICIO_NO_DISPONIBLE");
  let s;
  try{s=await arrancar();return await s.atender(req);}
  catch(_){return fallo(503,"ZX_SERVICIO_NO_DISPONIBLE");}
  finally{if(s&&typeof s.cerrarPools==="function")try{await s.cerrarPools()}catch(_){}}
 };
}
