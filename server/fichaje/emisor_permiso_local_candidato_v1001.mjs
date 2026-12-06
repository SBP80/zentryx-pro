// Candidato de servidor exclusivo de Pruebas. Sin endpoint, credenciales ni escrituras remotas.
// autorizar debe consultar sesión viva y permiso Fichaje del servidor, nunca confiar en el formulario.
// El almacén inyectado debe registrar y consumir retos de forma atómica, bajo la identidad autorizada.
// La opción en memoria solo sirve en laboratorio; no habilita despliegues distribuidos.
import {crearVerificadorPresencia} from "../../pruebas/fichaje-local/src/core/verificador_presencia_local_v1001.mjs";
import {MAX_PERMISO_MS} from "../../pruebas/fichaje-local/src/core/permiso_local_v1001.mjs";
export const ZX_VERSION="1001";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fallo=()=>Object.assign(Error("ZX_EMISION_DENEGADA"),{codigo:"ZX_EMISION_DENEGADA"});
const enc=new TextEncoder(),b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const bytes=(v,max)=>{if(!(v instanceof Uint8Array)||!v.length||v.length>max)throw fallo();return Uint8Array.from(v);};
export function crearEmisorPermisoLocal({origen,emisorId,clavePrivada,autorizar,habilitar=false,crypto=globalThis.crypto,reloj=()=>Date.now(),duracionMs=MAX_PERMISO_MS,almacenRetos=null}){
 if(new URL(origen).origin!==origen||!origen.startsWith("https://")||!/^[a-z0-9_-]{1,64}$/.test(emisorId)||clavePrivada?.type!=="private"||clavePrivada.extractable!==false||clavePrivada.algorithm?.name!=="ECDSA"||clavePrivada.algorithm.namedCurve!=="P-256"||!clavePrivada.usages.includes("sign")||typeof autorizar!=="function"||!Number.isSafeInteger(duracionMs)||duracionMs<1||duracionMs>MAX_PERMISO_MS)throw fallo();
 const retos=new Map();let ultimo=-1,bloqueado=false;
 const mismoContexto=(a,b)=>!!a&&!!b&&a.sesion===b.sesion&&!!a.cuenta&&!!b.cuenta&&["entorno","empresa_id","propietario","usuario_id"].every(k=>a.cuenta[k]===b.cuenta[k]);
 const memoria={
  async guardar(r,t){
   for(const [k,v] of retos)if(t>=v.vence)retos.delete(k);
   if(retos.size>=64||retos.has(r.retoId)||[...retos.values()].filter(v=>v.a.cuenta.propietario===r.a.cuenta.propietario).length>=4)throw fallo();
   retos.set(r.retoId,structuredClone(r));
  },
  async consumir(id,a,t){const r=retos.get(id);if(!r||!mismoContexto(r.a,a))return null;retos.delete(id);return t<r.vence?structuredClone(r):null;}
 };
 const almacen=almacenRetos??memoria;
 if(typeof almacen.guardar!=="function"||typeof almacen.consumir!=="function")throw fallo();
 const dec=(s,max)=>{if(typeof s!=="string"||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw fallo();const b=Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));if(b.length>max||b64(b)!==s)throw fallo();return b;};
 function ahora(){const t=reloj();if(bloqueado||!Number.isSafeInteger(t)||t<0||t<ultimo){bloqueado=true;retos.clear();throw fallo();}ultimo=t;return t;}
 async function identidad(token){
  if(habilitar!==true||typeof token!=="string"||!token||token.length>8192)throw fallo();
  const a=await autorizar(token);
  if(a?.entorno!=="pruebas"||a.empresa_id!=="allcalor-pruebas"||!uuid.test(a.propietario)||!uuid.test(a.usuario_id)||!uuid.test(a.sesion_id)||a.sesion_vigente!==true||a.fichaje_autorizado!==true)throw fallo();
  return {cuenta:{entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:a.propietario,usuario_id:a.usuario_id},sesion:a.sesion_id};
 }
 const misma=mismoContexto;
 async function preparar({token,credencialId,clavePublicaSPKI}={}){
  try{
   const id=bytes(credencialId,1024),spki=bytes(clavePublicaSPKI,512);
   const a=await identidad(token);await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
   const t=ahora();
   const v=crearVerificadorPresencia({origen,credencialId:id,clavePublicaSPKI:spki,crypto,reloj:()=>t});
   const opciones=v.solicitar(),retoId=crypto.randomUUID();
   await almacen.guardar({retoId,a,id:b64(id),spki:b64(spki),reto:b64(opciones.challenge),inicio:t,vence:t+60000,origen,emisorId},t);
   if(ahora()>=t+60000)throw fallo();
   return {retoId,opciones};
  }catch{throw fallo();}
 }
 async function confirmar({token,retoId,asercion}={}){
  try{
   if(habilitar!==true||!uuid.test(retoId||""))throw fallo();
   const a=await identidad(token),r=await almacen.consumir(retoId,a,ahora());
   if(!r||r.retoId!==retoId||r.origen!==origen||r.emisorId!==emisorId||!Number.isSafeInteger(r.inicio)||r.vence!==r.inicio+60000||ahora()<r.inicio||ahora()>=r.vence||!misma(a,r.a))throw fallo();
   const v=crearVerificadorPresencia({origen,credencialId:dec(r.id,1024),clavePublicaSPKI:dec(r.spki,512),crypto,reloj:ahora,retoGuardado:{reto:dec(r.reto,32),inicio:r.inicio}});
   await v.verificar(asercion);
   if(!misma(await identidad(token),r.a))throw fallo();
   const t=ahora();if(t>=r.vence||!Number.isSafeInteger(t+duracionMs))throw fallo();
   const p={version:1,emisor:emisorId,audiencia:origen,permiso_id:crypto.randomUUID(),cuenta:r.a.cuenta,alcance:"fichaje_local_pruebas",emitido_ms:t,vence_ms:t+duracionMs,credencial_id:r.id,credencial_spki:r.spki};
   const d=enc.encode(JSON.stringify(p)),sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},clavePrivada,d);
   if(ahora()>=r.vence)throw fallo();
   return {contenido:b64(d),firma:b64(sig)};
  }catch{throw fallo();}
 }
 return Object.freeze({preparar,confirmar});
}
