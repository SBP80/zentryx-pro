// ZX confirmación de recuperación V1001. Exclusivamente Preview del proyecto de Pruebas.
import {crearHandler} from "./recuperacion-v1001.mjs";
export default async function handler(req,res){
 try{
  if(process.env.VERCEL_ENV!=="preview")throw Error("ZX_ENTORNO_INVALIDO");
  const {Client}=await import("pg");
  return await crearHandler({env:process.env,ca:process.env.ZX_FICHAJE_DB_CA,Client,fetcher:fetch,decodificar:v=>JSON.parse(Buffer.from(v,"base64url").toString("utf8")),confirmacionPiloto:true})(req,res);
 }catch{
  res.setHeader("Cache-Control","no-store");return res.status(503).json({version:"1001",codigo:"ZX_SERVICIO_NO_DISPONIBLE"});
 }
}
