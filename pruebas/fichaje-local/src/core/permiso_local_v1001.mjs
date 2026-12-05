// Candidato V1001, aislado. No otorga sesión Supabase ni acceso al registro.
// La clave del emisor debe venir de configuración de confianza, nunca del permiso.
export const ZX_VERSION="1001";
export const MAX_PERMISO_MS=24*60*60*1000;
const fallo=()=>Object.assign(Error("ZX_PERMISO_LOCAL_INVALIDO"),{codigo:"ZX_PERMISO_LOCAL_INVALIDO"});
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const claves=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===ks.slice().sort().join(",");
const b64=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
function bytes(s,max){
 if(typeof s!=="string"||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw fallo();
 const b=Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
 if(!b.length||b.length>max||b64(b)!==s)throw fallo();return b;
}
const ms=x=>Number.isSafeInteger(x)&&x>=0;
const cuentaValida=c=>claves(c,["entorno","empresa_id","propietario","usuario_id"])&&c.entorno==="pruebas"&&c.empresa_id==="allcalor-pruebas"&&uuid.test(c.propietario)&&uuid.test(c.usuario_id);
const iguales=(a,b)=>a.entorno===b.entorno&&a.empresa_id===b.empresa_id&&a.propietario===b.propietario&&a.usuario_id===b.usuario_id;
export function crearVerificadorPermiso({origen,emisorId,claveEmisorSPKI,crypto=globalThis.crypto,reloj=()=>Date.now()}){
 try{
  const u=new URL(origen);
  if(u.protocol!=="https:"||u.origin!==origen||typeof emisorId!=="string"||!/^[a-z0-9_-]{1,64}$/.test(emisorId)||typeof crypto?.subtle?.verify!=="function"||typeof reloj!=="function")throw fallo();
 }catch{throw fallo();}
 if(!(claveEmisorSPKI instanceof ArrayBuffer)&&!ArrayBuffer.isView(claveEmisorSPKI))throw fallo();
 const spki=new Uint8Array(claveEmisorSPKI instanceof ArrayBuffer?claveEmisorSPKI:claveEmisorSPKI.buffer,claveEmisorSPKI.byteOffset||0,claveEmisorSPKI.byteLength).slice();
 if(!spki.length||spki.length>512)throw fallo();
 let ultimoReloj=-1,relojInvalido=false;
 function ahora(){
  const t=reloj();if(relojInvalido||!ms(t)||t<ultimoReloj){relojInvalido=true;throw fallo();}ultimoReloj=t;return t;
 }
 async function verificar(sobre,cuentaEsperada){
  try{
   if(!claves(sobre,["contenido","firma"])||!cuentaValida(cuentaEsperada))throw fallo();
   // Copiar el contexto esperado antes de las operaciones asincronas.
   const cuenta={...cuentaEsperada},contenido=bytes(sobre.contenido,4096),firma=bytes(sobre.firma,64);
   if(firma.length!==64)throw fallo();
   const pk=await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
   // Firma ES256 en formato P1363 sobre bytes UTF-8 exactos del documento.
   if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pk,firma,contenido))throw fallo();
   const p=JSON.parse(dec.decode(contenido));
   if(!claves(p,["version","emisor","audiencia","permiso_id","cuenta","alcance","emitido_ms","vence_ms","credencial_id","credencial_spki"])||p.version!==1||p.emisor!==emisorId||p.audiencia!==origen||!uuid.test(p.permiso_id)||!cuentaValida(p.cuenta)||!iguales(cuenta,p.cuenta)||p.alcance!=="fichaje_local_pruebas"||!ms(p.emitido_ms)||!ms(p.vence_ms)||p.vence_ms<=p.emitido_ms||p.vence_ms-p.emitido_ms>MAX_PERMISO_MS)throw fallo();
   const id=bytes(p.credencial_id,1024),credencial=bytes(p.credencial_spki,512);
   await crypto.subtle.importKey("spki",credencial,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
   const t=ahora();
   if(t<p.emitido_ms||t>=p.vence_ms)throw fallo();
   return Object.freeze({permisoId:p.permiso_id,cuenta:Object.freeze({...p.cuenta}),origen,emitidoMs:p.emitido_ms,venceMs:p.vence_ms,credencialId:id,clavePublicaSPKI:credencial,soloLocal:true});
  }catch{throw fallo();}
 }
 return Object.freeze({verificar});
}
