// Adaptador HTTP de Pruebas. No despliega ni activa el servicio por sí solo.
import {crearEmisorPermisoLocal} from "./emisor_permiso_local_candidato_v1001.mjs";
import {crearAutorizadorPermisoPruebas} from "./autorizar_permiso_pruebas_v1001.mjs";
import {crearAlmacenRetosPG} from "./almacen_retos_pg_candidato_v1001.mjs";
export const ZX_VERSION="1001";
export const RUTA="/api/fichaje/permiso-local";
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fallo=()=>Error("ZX_PETICION_INVALIDA");
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
function bytes(s,max){if(typeof s!=="string"||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw fallo();const b=Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));if(b.length>max||b64(b)!==s)throw fallo();return b;}
function claves(o,k){return o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===k.slice().sort().join(",");}
async function cuerpo(req){
 const limite=18000,decl=req.headers.get("content-length");
 if(decl!==null&&(!/^\d+$/.test(decl)||Number(decl)>limite)||!req.body)throw fallo();
 const reader=req.body.getReader(),partes=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limite){await reader.cancel();throw fallo();}partes.push(value);}}
 finally{reader.releaseLock();}
 const b=new Uint8Array(n);let i=0;for(const p of partes){b.set(p,i);i+=p.length;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b));
}
const responder=(status,data)=>new Response(JSON.stringify({version:1,...data}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
export function crearApiPermisoLocal({origen,emisor,habilitar=false}){
 if(new URL(origen).origin!==origen||!origen.startsWith("https://")||typeof emisor?.preparar!=="function"||typeof emisor?.confirmar!=="function")throw fallo();
 return async req=>{
  if(habilitar!==true)return responder(503,{codigo:"ZX_EMISION_DESACTIVADA"});
  try{
   const u=new URL(req.url);
   if(u.origin!==origen||u.pathname!==RUTA||u.search||req.method!=="POST"||req.headers.get("origin")!==origen||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return responder(400,{codigo:"ZX_PETICION_INVALIDA"});
   const cab=req.headers.get("authorization")||"",token=cab.startsWith("Bearer ")?cab.slice(7):"";
   if(token.length>8192||!jwt.test(token))return responder(401,{codigo:"ZX_SESION_INVALIDA"});
   let b,entrada;
   try{
    b=await cuerpo(req);
    if(b?.accion==="preparar"&&claves(b,["accion","credencialId","clavePublicaSPKI"]))entrada={token,credencialId:bytes(b.credencialId,1024),clavePublicaSPKI:bytes(b.clavePublicaSPKI,512)};
    else if(b?.accion==="confirmar"&&claves(b,["accion","retoId","asercion"])&&uuid.test(b.retoId)&&claves(b.asercion,["rawId","clientDataJSON","authenticatorData","signature"])){
     const a=b.asercion;entrada={token,retoId:b.retoId,asercion:{type:"public-key",rawId:bytes(a.rawId,1024),response:{clientDataJSON:bytes(a.clientDataJSON,8192),authenticatorData:bytes(a.authenticatorData,1024),signature:bytes(a.signature,72)}}};
    }else throw fallo();
   }catch{return responder(400,{codigo:"ZX_PETICION_INVALIDA"});}
   if(b.accion==="preparar"){
    const r=await emisor.preparar(entrada);
    return responder(200,{codigo:"ZX_RETO_PREPARADO",retoId:r.retoId,opciones:{challenge:b64(r.opciones.challenge),rpId:r.opciones.rpId,allowCredentials:r.opciones.allowCredentials.map(c=>({type:"public-key",id:b64(c.id)})),userVerification:"required",timeout:60000}});
   }
   const permiso=await emisor.confirmar(entrada);
   return responder(200,{codigo:"ZX_PERMISO_EMITIDO",permiso});
  }catch{return responder(403,{codigo:"ZX_EMISION_DENEGADA"});}
 };
}
// Composición para futura infraestructura de Pruebas: clave privada ya importada,
// conexión de rol exclusivo y clave pública Auth. Sin secretos ni dominio implícitos.
export function crearServicioPermisoPruebas({origen,emisorId,clavePrivada,conectar,clavePublica,fetcher,decodificar,crypto=globalThis.crypto,reloj=()=>Date.now(),habilitar=false}){
 const autorizar=crearAutorizadorPermisoPruebas({fetcher,clavePublica,decodificar,reloj});
 const emisor=crearEmisorPermisoLocal({origen,emisorId,clavePrivada,autorizar,almacenRetos:crearAlmacenRetosPG({conectar}),crypto,reloj,habilitar});
 return crearApiPermisoLocal({origen,emisor,habilitar});
}
