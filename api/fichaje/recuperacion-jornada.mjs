// ZX Fichaje V1002: endpoint de recuperación histórica, solo Preview protegido.
import {configuracion} from "./recuperacion-v1001.mjs";
import {crearVerificador} from "../../server/fichaje/transporte_recuperacion_v1001.mjs";
import {crearRecuperacionJornada,ZX_VERSION} from "../../server/fichaje/recuperacion_jornada_v1002.mjs";
const RUTA="/api/fichaje/recuperacion-jornada";
const HOST=/^zentryx-fichaje-cloud-pruebas-[a-z0-9-]+-zx-proyectos-pruebas\.vercel\.app$/;
const jwt=/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export function crearHandler({env,Client,fetcher,decodificar}){
 if(env.VERCEL_ENV!=="preview"||!HOST.test(env.VERCEL_URL||"")||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.ZX_FICHAJE_AUTH_PUBLICA||""))throw Error("ZX_CONFIG_SERVIDOR");
 const cfg=configuracion(env,env.ZX_FICHAJE_DB_CA);
 const verificar=crearVerificador({fetcher,clavePublica:env.ZX_FICHAJE_AUTH_PUBLICA,decodificar});
 const recuperar=crearRecuperacionJornada({verificar,conectar:async()=>{const db=new Client(cfg);try{await db.connect();return db;}catch(e){try{await db.end();}catch{}throw e;}},habilitarConfirmacion:env.ZX_FICHAJE_RECUPERACION_ACTIVA==="1"});
 return async(req,res)=>{
  res.setHeader("Cache-Control","no-store, private");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","no-referrer");
  const send=(status,codigo)=>res.status(status).json({version:ZX_VERSION,codigo});
  if(req.headers.host!==env.VERCEL_URL||req.url!==RUTA)return send(400,"ZX_PETICION_INVALIDA");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return send(405,"ZX_METODO_INVALIDO");}
  if(req.headers.origin!=="https://"+env.VERCEL_URL)return send(403,"ZX_ORIGEN_INVALIDO");
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"]||""))return send(415,"ZX_PETICION_INVALIDA");
  const a=req.headers.authorization;
  if(typeof a!=="string"||a.length>8199||!jwt.test(a))return send(401,"ZX_SESION_INVALIDA");
  const n=req.headers["content-length"];if(n!==undefined&&(!/^\d+$/.test(n)||Number(n)>70000))return send(413,"ZX_PETICION_INVALIDA");
  let body=req.body;
  try{const s=typeof body==="string"?body:JSON.stringify(body);if(typeof s!=="string")return send(400,"ZX_PETICION_INVALIDA");if(Buffer.byteLength(s)>70000)return send(413,"ZX_PETICION_INVALIDA");body=JSON.parse(s);}catch{return send(400,"ZX_PETICION_INVALIDA");}
  try{const r=await recuperar({token:a.slice(7),body});return res.status(r.status).json(r.body);}catch{return send(503,"ZX_SERVICIO_NO_DISPONIBLE");}
 };
}
export default async function handler(req,res){
 try{const {Client}=await import("pg");return await crearHandler({env:process.env,Client,fetcher:fetch,decodificar:v=>JSON.parse(Buffer.from(v,"base64url").toString("utf8"))})(req,res);}
 catch{res.setHeader("Cache-Control","no-store, private");return res.status(503).json({version:ZX_VERSION,codigo:"ZX_SERVICIO_NO_DISPONIBLE"});}
}
