// V1001 - Entrada de perfil para publicación aislada. Cerrada por defecto.
// No inicia conexiones para peticiones inválidas ni si falta la activación.
import {crearApiPerfilSesion,crearServidorSesionCloud,RUTA} from "../../server/sesion/arranque_cloud.mjs";
const desactivada=crearApiPerfilSesion();
export async function atender(req){
 const u=new URL(req.url),origen=req.headers.get("origin"),token=req.headers.get("authorization");
 if(u.pathname!==RUTA||u.search||req.method!=="GET"||(origen!==null&&origen!==u.origin)||typeof token!=="string"||token.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||process.env.VERCEL_ENV!=="preview"||process.env.ZX_SESION_CLOUD_ACTIVA!=="1")return desactivada(req);
 let s;
 try{
  const {Pool}=await import("pg");
  s=await crearServidorSesionCloud({env:process.env,crearPool:opciones=>{const p=new Pool(opciones);p.on("error",()=>{});return p;}});
  return await s.atender(req);
 }catch(_){return new Response(JSON.stringify({ok:false,codigo:"ZX_SERVICIO_NO_DISPONIBLE"}),{status:503,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Authorization"}});}
 finally{if(s)try{await s.cerrarPools()}catch(_){}}
}
export default {fetch:atender};
