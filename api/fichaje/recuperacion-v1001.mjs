// ZX endpoint de recuperación: confirmación limitada al piloto de 01 y 02/12/2026.
import {crearImportador,crearVerificador,ZX_VERSION} from "../../server/fichaje/transporte_recuperacion_v1001.mjs";
const REF="vgjojudvojnhmnmmlhnz",HOST="aws-1-eu-north-1.pooler.supabase.com",ROL="zx_fichaje_importacion_prueba";
export function configuracion(env,ca){
 if(env.ZX_FICHAJE_PRUEBAS_REF!==REF||env.ZX_FICHAJE_DB_HOST!==HOST||typeof ca!=="string"||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca))throw Error("ZX_CONFIG_SERVIDOR");
 const raw=env.ZX_FICHAJE_DB_IMPORTACION;
 if(typeof raw!=="string"||!raw||raw.length>4096)throw Error("ZX_CONFIG_SERVIDOR");
 let password=raw,port=5432;
 if(/^postgres(?:ql)?:\/\//i.test(raw)){
  const u=new URL(raw);
  if(u.hostname!==HOST||decodeURIComponent(u.username)!==ROL+"."+REF||u.pathname!=="/postgres"||!["5432","6543",""].includes(u.port)||u.hash)throw Error("ZX_CONFIG_SERVIDOR");
  password=decodeURIComponent(u.password);port=Number(u.port||5432);
 }
 if(!password||typeof env.ZX_FICHAJE_AUTH_PUBLICA!=="string"||!env.ZX_FICHAJE_AUTH_PUBLICA)throw Error("ZX_CONFIG_SERVIDOR");
 return {host:HOST,port,database:"postgres",user:ROL+"."+REF,password,ssl:{ca,rejectUnauthorized:true,servername:HOST},connectionTimeoutMillis:5000,query_timeout:10000};
}
export function crearHandler({env,ca,Client,fetcher,decodificar,confirmacionPiloto=false}){
 const cfg=configuracion(env,ca);
 const verificar=crearVerificador({fetcher,clavePublica:env.ZX_FICHAJE_AUTH_PUBLICA,decodificar});
 const revisar=crearImportador({verificar,conectar:async()=>{const db=new Client(cfg);try{await db.connect();return db;}catch(e){try{await db.end();}catch{}throw e;}},habilitarConfirmacion:confirmacionPiloto===true});
 return async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("X-Content-Type-Options","nosniff");
  const send=(status,codigo)=>res.status(status).json({version:ZX_VERSION,codigo});
  if(req.method!=="POST"){res.setHeader("Allow","POST");return send(405,"ZX_METODO_INVALIDO");}
  if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"]||"")))return send(415,"ZX_PETICION_INVALIDA");
  const length=Number(req.headers["content-length"]||0);if(!Number.isFinite(length)||length>70000)return send(413,"ZX_PETICION_INVALIDA");
  const a=req.headers.authorization;
  if(typeof a!=="string"||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(a))return send(401,"ZX_SESION_INVALIDA");
  let body=req.body;
  if(typeof body==="string"){if(body.length>70000)return send(413,"ZX_PETICION_INVALIDA");try{body=JSON.parse(body);}catch{return send(400,"ZX_PETICION_INVALIDA");}}
  if(body?.accion==="confirmar"&&(!confirmacionPiloto||!Array.isArray(body.copia?.jornadas)||body.copia.jornadas.length!==1||!["2026-12-01","2026-12-02"].includes(body.copia.jornadas[0]?.fecha)))return send(409,"ZX_CONFIRMACION_FUERA_PILOTO");
  try{const r=await revisar({token:a.slice(7),body});return res.status(r.status).json(r.body);}
  catch{return send(503,"ZX_SERVICIO_NO_DISPONIBLE");}
 };
}
export default async function handler(req,res){
 try{
  const {Client}=await import("pg");
  const ca=process.env.ZX_FICHAJE_DB_CA;
  const h=crearHandler({env:process.env,ca,Client,fetcher:fetch,decodificar:v=>JSON.parse(Buffer.from(v,"base64url").toString("utf8"))});
  return h(req,res);
 }catch{
  res.setHeader("Cache-Control","no-store");return res.status(503).json({version:ZX_VERSION,codigo:"ZX_SERVICIO_NO_DISPONIBLE"});
 }
}
