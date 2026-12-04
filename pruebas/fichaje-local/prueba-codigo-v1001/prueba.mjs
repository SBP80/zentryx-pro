// Diagnóstico V1001. Sin cuenta real, sin persistencia de datos de la app ni red.
import {crearVerificadorPresencia} from "../src/core/verificador_presencia_local_v1001.mjs?v=1001";
export const ZX_VERSION="1001";
const $=id=>document.getElementById(id);
let verificador=null,ocupado=false,compatible=false;
const estado=t=>{$("estado").textContent=t;};
const actualizar=()=>{$("red").textContent=navigator.onLine?"Con conexión":"Sin conexión";$("crear").disabled=!compatible||ocupado||!!verificador||!navigator.onLine;$("verificar").disabled=ocupado||!verificador;};
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
window.addEventListener("online",actualizar);window.addEventListener("offline",actualizar);
function errorSeguro(e){const n=e?.name;return ["NotAllowedError","NotSupportedError","SecurityError","InvalidStateError","AbortError","ConstraintError","TypeError"].includes(n)?n:"Verificación rechazada";}
$("crear").addEventListener("click",async()=>{
 if(ocupado||!compatible||verificador||!navigator.onLine)return;
 ocupado=true;actualizar();estado("Confirma la solicitud del iPhone.");
 try{
  const challenge=crypto.getRandomValues(new Uint8Array(32)),uid=crypto.getRandomValues(new Uint8Array(32));
  const c=await navigator.credentials.create({publicKey:{challenge,rp:{name:"ZX Fichaje — prueba temporal",id:location.hostname},user:{id:uid,name:"prueba-temporal-"+crypto.randomUUID().slice(0,8),displayName:"ZX prueba de desbloqueo"},pubKeyCredParams:[{type:"public-key",alg:-7}],authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"required",userVerification:"required"},attestation:"none",timeout:60000}});
  const r=c?.response,j=JSON.parse(new TextDecoder().decode(r.clientDataJSON));
  if(c.type!=="public-key"||j.type!=="webauthn.create"||j.origin!==location.origin||j.challenge!==b64(challenge)||j.crossOrigin===true||r.getPublicKeyAlgorithm()!==-7)throw Error("Credencial no válida");
  const ad=new Uint8Array(r.getAuthenticatorData()),rp=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(location.hostname)));
  if(ad.length<37||(ad[32]&5)!==5||!rp.every((v,i)=>ad[i]===v))throw Error("Presencia no verificada");
  const pk=r.getPublicKey();if(!pk)throw Error("Sin clave pública");
  verificador=crearVerificadorPresencia({origen:location.origin,credencialId:c.rawId,clavePublicaSPKI:pk});
  estado("Clave de prueba preparada. No cierres esta página.");
 }catch(e){estado("No se pudo preparar la clave: "+errorSeguro(e)+".");}finally{ocupado=false;actualizar();}
});
$("verificar").addEventListener("click",async()=>{
 if(!verificador||ocupado)return;
 ocupado=true;actualizar();estado("Confirma la solicitud del iPhone.");
 const sinRed=!navigator.onLine;
 try{
  const c=await navigator.credentials.get({publicKey:verificador.solicitar()});
  await verificador.verificar(c);
  estado(sinRed&&!navigator.onLine?"CORRECTO: identidad comprobada sin conexión.":"CORRECTO: identidad comprobada con conexión.");
 }catch(e){verificador.cancelar();estado("No se pudo comprobar: "+errorSeguro(e)+".");}finally{ocupado=false;actualizar();}
});
(async()=>{try{compatible=!!(isSecureContext&&window.PublicKeyCredential&&navigator.credentials&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());estado(compatible?"Compatible. Pulsa Preparar clave de prueba.":"El dispositivo no informa de un método de identificación compatible.");}catch{estado("No se pudo consultar la compatibilidad.");}finally{actualizar();}})();
