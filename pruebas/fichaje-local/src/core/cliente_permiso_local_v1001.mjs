// Serialización de WebAuthn para el servicio del mismo origen. No maneja tokens.
export const ZX_VERSION="1001";
const fallo=()=>Object.assign(Error("ZX_EMISION_DENEGADA"),{codigo:"ZX_EMISION_DENEGADA"});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function b64(v,max){if(!(v instanceof ArrayBuffer)&&!ArrayBuffer.isView(v))throw fallo();const b=v instanceof ArrayBuffer?new Uint8Array(v):new Uint8Array(v.buffer,v.byteOffset,v.byteLength);if(!b.length||b.length>max)throw fallo();return btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");}
function bytes(s,max){if(typeof s!=="string"||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw fallo();const b=Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));if(b64(b,max)!==s)throw fallo();return b;}
export function crearClientePermisoLocal({origen,peticion}){
 const u=new URL(origen);if(u.origin!==origen||u.protocol!=="https:"||typeof peticion!=="function")throw fallo();
 let pendiente=null,g=0;
 function cancelar(){g++;pendiente=null;}
 async function preparar({credencialId,clavePublicaSPKI}){
  cancelar();const n=g,id=b64(credencialId,1024);
  const r=await peticion({accion:"preparar",credencialId:id,clavePublicaSPKI:b64(clavePublicaSPKI,512)});
  const o=r?.opciones;
  if(n!==g||r.version!==1||r.codigo!=="ZX_RETO_PREPARADO"||!uuid.test(r.retoId)||o?.rpId!==u.hostname||o.userVerification!=="required"||o.timeout!==60000||o.allowCredentials?.length!==1||o.allowCredentials[0].type!=="public-key"||o.allowCredentials[0].id!==id)throw fallo();
  const challenge=bytes(o.challenge,32);if(challenge.length!==32)throw fallo();
  pendiente={retoId:r.retoId,id};
  return {challenge,rpId:u.hostname,allowCredentials:[{type:"public-key",id:bytes(id,1024)}],userVerification:"required",timeout:60000};
 }
 async function confirmar(c){
  const p=pendiente,n=g;pendiente=null;
  if(!p||c?.type!=="public-key"||b64(c.rawId,1024)!==p.id)throw fallo();
  const a=c.response,r=await peticion({accion:"confirmar",retoId:p.retoId,asercion:{rawId:p.id,clientDataJSON:b64(a.clientDataJSON,8192),authenticatorData:b64(a.authenticatorData,1024),signature:b64(a.signature,72)}});
  if(n!==g||r?.version!==1||r.codigo!=="ZX_PERMISO_EMITIDO"||Object.keys(r.permiso??{}).sort().join(",")!=="contenido,firma")throw fallo();
  bytes(r.permiso.contenido,4096);if(bytes(r.permiso.firma,64).length!==64)throw fallo();
  // El almacén verifica firma, cuenta y vigencia antes de instalar.
  return r.permiso;
 }
 return Object.freeze({preparar,confirmar,cancelar});
}
