// Candidato aislado. Verifica una prueba WebAuthn local, NO autentica ante Supabase.
// No concede por sí solo acceso al registro ni almacena credenciales o tokens.
export const ZX_VERSION="1001";
const fail=()=>Object.assign(Error("ZX_PRESENCIA_NO_VERIFICADA"),{codigo:"ZX_PRESENCIA_NO_VERIFICADA"});
const bytes=(v,max)=>{
 if(!(v instanceof ArrayBuffer)&&!ArrayBuffer.isView(v))throw fail();
 const b=v instanceof ArrayBuffer?new Uint8Array(v):new Uint8Array(v.buffer,v.byteOffset,v.byteLength);
 if(!b.length||b.length>max)throw fail();return Uint8Array.from(b);
};
const igual=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const base64url=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
function firmaES256(v){
 const d=bytes(v,72);
 if(d[0]!==0x30||d[1]!==d.length-2||d.length<8)throw fail();
 let i=2;const out=new Uint8Array(64);
 for(const offset of [0,32]){
  if(d[i++]!==2)throw fail();
  const n=d[i++];if(!n||n>33||i+n>d.length)throw fail();
  let x=d.subarray(i,i+n);i+=n;
  if(x[0]&128)throw fail();
  if(x.length>1&&x[0]===0){if(!(x[1]&128))throw fail();x=x.subarray(1);}
  if(x.length>32||x.every(v=>v===0))throw fail();
  out.set(x,offset+32-x.length);
 }
 if(i!==d.length)throw fail();
 return out;
}
export function crearVerificadorPresencia({origen,credencialId,clavePublicaSPKI,crypto=globalThis.crypto,reloj=()=>Date.now(),retoGuardado=null}){
 let u;try{u=new URL(origen);}catch{throw fail();}
 if(u.protocol!=="https:"||u.origin!==origen||typeof crypto?.subtle?.verify!=="function"||typeof crypto.getRandomValues!=="function"||typeof reloj!=="function")throw fail();
 const id=bytes(credencialId,1024),spki=bytes(clavePublicaSPKI,512),rpId=u.hostname;
 // Solo el servidor debe restaurar retos desde su almacén de confianza.
 let pendiente=null;
 if(retoGuardado!==null){
  const reto=bytes(retoGuardado.reto,32),inicio=retoGuardado.inicio;
  if(reto.length!==32||!Number.isSafeInteger(inicio)||inicio<0)throw fail();
  pendiente={reto,inicio};
 }
 const ahora=()=>{const t=reloj();if(!Number.isSafeInteger(t)||t<0)throw fail();return t;};
 function solicitar(){
  const reto=crypto.getRandomValues(new Uint8Array(32)),inicio=ahora();
  pendiente={reto,inicio};
  return {challenge:reto.slice(),rpId,allowCredentials:[{type:"public-key",id:id.slice()}],userVerification:"required",timeout:60000};
 }
 function cancelar(){pendiente=null;}
 async function verificar(c){
  const p=pendiente;pendiente=null;
  try{
   if(!p||ahora()<p.inicio||ahora()-p.inicio>=60000||c?.type!=="public-key"||!igual(bytes(c.rawId,1024),id))throw fail();
   const r=c.response,cd=bytes(r.clientDataJSON,8192),ad=bytes(r.authenticatorData,1024),sig=firmaES256(r.signature);
   const j=JSON.parse(dec.decode(cd));
   if(j.type!=="webauthn.get"||j.origin!==origen||j.challenge!==base64url(p.reto)||(j.crossOrigin!==undefined&&j.crossOrigin!==false)||j.topOrigin!==undefined)throw fail();
   const hashRP=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(rpId)));
   // Solo aserciones ES256 sin extensiones solicitadas: UP y UV obligatorios.
   if(ad.length!==37||!igual(ad.subarray(0,32),hashRP)||(ad[32]&5)!==5||(ad[32]&0xc0)!==0||((ad[32]&16)!==0&&(ad[32]&8)===0))throw fail();
   const hashCD=new Uint8Array(await crypto.subtle.digest("SHA-256",cd)),mensaje=new Uint8Array(ad.length+hashCD.length);
   mensaje.set(ad);mensaje.set(hashCD,ad.length);
   const pk=await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
   if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pk,sig,mensaje)||ahora()<p.inicio||ahora()-p.inicio>=60000)throw fail();
   return {presenciaVerificada:true,verificadoEn:ahora(),soloLocal:true};
  }catch{throw fail();}
 }
 return Object.freeze({solicitar,verificar,cancelar});
}
