// ZX Fichaje V1001: entrada Vercel de emisión de permisos de Pruebas.
import {webcrypto,createPrivateKey,createPublicKey} from "node:crypto";
import {crearServicioPermisoPruebas,RUTA} from "../../server/fichaje/api_permiso_local_pruebas_v1001.mjs";
export const ZX_VERSION="1001";
const REF="vgjojudvojnhmnmmlhnz",HOST="aws-1-eu-north-1.pooler.supabase.com",ROL="zx_fichaje_retos_prueba",EMISOR="zx-fichaje-pruebas-1";
const fallo=()=>Error("ZX_CONFIG_SERVIDOR");
export function configuracion(env){
 const ca=env.ZX_FICHAJE_DB_CA,password=env.ZX_FICHAJE_DB_RETOS,pk=env.ZX_FICHAJE_FIRMA_PKCS8_HEX,host=env.VERCEL_URL;
 if(env.VERCEL_ENV!=="preview"||env.ZX_FICHAJE_PRUEBAS_REF!==REF||env.ZX_FICHAJE_DB_HOST!==HOST||typeof host!=="string"||!/^zentryx-fichaje-cloud-pruebas-[a-z0-9-]+-zx-proyectos-pruebas\.vercel\.app$/.test(host)||typeof ca!=="string"||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca)||typeof password!=="string"||!/^[a-f0-9]{64}$/.test(password)||typeof pk!=="string"||pk.length>2048||!/^(?:[a-f0-9]{2})+$/.test(pk)||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.ZX_FICHAJE_AUTH_PUBLICA||""))throw fallo();
 return {origen:"https://"+host,emisorId:EMISOR,db:{host:HOST,port:5432,database:"postgres",user:ROL+"."+REF,password,ssl:{ca,rejectUnauthorized:true,servername:HOST},connectionTimeoutMillis:5000,query_timeout:10000}};
}
const respuesta=(status,data)=>new Response(JSON.stringify({version:1,...data}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
export async function crearHandler({env,Client,fetcher,crypto=webcrypto}){
 const cfg=configuracion(env);
 if(typeof Client!=="function"||typeof fetcher!=="function")throw fallo();
 const pk=Buffer.from(env.ZX_FICHAJE_FIRMA_PKCS8_HEX,"hex");
 let privada,publica;
 try{
  const k=createPrivateKey({key:pk,format:"der",type:"pkcs8"});
  if(k.asymmetricKeyType!=="ec"||k.asymmetricKeyDetails?.namedCurve!=="prime256v1")throw fallo();
  publica=createPublicKey(k).export({format:"der",type:"spki"}).toString("base64url");
  privada=await crypto.subtle.importKey("pkcs8",pk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 }finally{pk.fill(0);}
 const conectar=async()=>{const db=new Client(cfg.db);try{await db.connect();return db;}catch(e){try{await db.end();}catch{}throw e;}};
 const servicio=crearServicioPermisoPruebas({origen:cfg.origen,emisorId:cfg.emisorId,clavePrivada:privada,conectar,clavePublica:env.ZX_FICHAJE_AUTH_PUBLICA,fetcher,decodificar:v=>JSON.parse(Buffer.from(v,"base64url").toString("utf8")),crypto,habilitar:env.ZX_FICHAJE_EMISION_ACTIVA==="1"});
 return async req=>{
  const u=new URL(req.url);
  // Solo clave pública de firma, nunca contraseña, clave privada o contexto de cuenta.
  if(req.method==="GET"&&u.origin===cfg.origen&&u.pathname===RUTA&&!u.search){
   if(env.ZX_FICHAJE_EMISION_ACTIVA!=="1")return respuesta(503,{codigo:"ZX_EMISION_DESACTIVADA"});
   return respuesta(200,{codigo:"ZX_EMISOR_PUBLICO",emisorId:cfg.emisorId,origen:cfg.origen,claveEmisorSPKI:publica});
  }
  return servicio(req);
 };
}
export default async function handler(req,res){
 const send=async r=>{for(const [k,v] of r.headers)res.setHeader(k,v);return res.status(r.status).send(await r.text());};
 try{
  const cfg=configuracion(process.env);
  if(req.headers.host!==new URL(cfg.origen).host||req.url!==RUTA||!["GET","POST"].includes(req.method))return send(respuesta(400,{codigo:"ZX_PETICION_INVALIDA"}));
  const {Client}=await import("pg"),h=await crearHandler({env:process.env,Client,fetcher:fetch});
  let body;
  if(req.method==="POST"){
   const n=req.headers["content-length"];
   if(n!==undefined&&(!/^\d+$/.test(n)||Number(n)>18000))return send(respuesta(413,{codigo:"ZX_PETICION_INVALIDA"}));
   if(req.body===undefined)return send(respuesta(400,{codigo:"ZX_PETICION_INVALIDA"}));
   body=typeof req.body==="string"?req.body:JSON.stringify(req.body);
   if(Buffer.byteLength(body)>18000)return send(respuesta(413,{codigo:"ZX_PETICION_INVALIDA"}));
  }
  const headers=new Headers();
  for(const name of ["authorization","origin","content-type"])if(typeof req.headers[name]==="string")headers.set(name,req.headers[name]);
  return send(await h(new Request(cfg.origen+RUTA,{method:req.method,headers,body})));
 }catch{return send(respuesta(503,{codigo:"ZX_SERVICIO_NO_DISPONIBLE"}));}
}
