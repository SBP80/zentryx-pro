// V1005: banco de pruebas físico. Emisor ficticio local, jamás utilizable para cuentas reales.
import {crearRegistroVinculado} from "../src/core/registro_vinculado_v1001.mjs";
import {crearRegistroSesionLocal} from "../src/core/registro_sesion_local_v1001.mjs";
import {crearAvanceRelojIDB} from "../src/core/reloj_idb_v1001.mjs";
import {revisar,acciones,tipos} from "../original-v1001/motor.mjs";
export const ZX_VERSION="1005";
const $=id=>document.getElementById(id),enc=new TextEncoder(),emisorId="fixture-iphone-v1005";
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const aviso=t=>{$("aviso").textContent=t;};
let db,cfg=null,servicio=null,opciones=null,ocupado=false,autorizada=false,compatible=false;
const fallo=e=>e?.codigo||(["NotAllowedError","NotSupportedError","SecurityError","InvalidStateError","AbortError","ConstraintError","TypeError"].includes(e?.name)?e.name:"Prueba no completada");
const abrir=()=>new Promise((resolve,reject)=>{const r=indexedDB.open("zx_fichaje_iphone_fixture_v1005",1);r.onupgradeneeded=()=>r.result.createObjectStore("prueba");r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("Almacenamiento bloqueado"));});
const leer=k=>new Promise((resolve,reject)=>{const tx=db.transaction("prueba","readonly"),r=tx.objectStore("prueba").get(k);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const guardar=(c,t)=>new Promise((resolve,reject)=>{const tx=db.transaction("prueba","readwrite"),s=tx.objectStore("prueba");s.add(c,"permiso");s.add(t,"reloj");tx.oncomplete=resolve;tx.onabort=()=>reject(Error("No se pudo guardar permiso de prueba"));});
function actualizar(){
 $("red").textContent=navigator.onLine?"Con conexión":"Sin conexión";
 $("crear").hidden=!!cfg;$("crear").disabled=!compatible||ocupado||!navigator.onLine||!!cfg;
 $("preparar").hidden=!cfg;$("preparar").disabled=ocupado||!compatible||!cfg;
 $("verificar").hidden=!opciones;$("verificar").disabled=ocupado||!opciones;
 $("acceso").hidden=autorizada;$("registro").hidden=!autorizada;
 for(const b of $("acciones").querySelectorAll("button"))b.disabled=ocupado;
}
function cerrar(){servicio?.cerrar();servicio=null;opciones=null;autorizada=false;$("acciones").replaceChildren();$("dias").replaceChildren();$("total").textContent="";$("estado").textContent="";actualizar();}
async function dibujar(){
 const d=await servicio.leerLocal(),r=revisar(d.local);
 $("estado").textContent=({fuera:"Fuera de jornada",dentro:"Trabajando",descanso:"Descanso",comida:"Comida"})[r.estado];
 $("total").textContent=d.vinculaciones.length+" movimientos guardados en este dispositivo";
 $("acciones").replaceChildren();
 for(const tipo of acciones[r.estado]){const b=document.createElement("button");b.type="button";b.dataset.tipo=tipo;b.textContent=tipos[tipo];b.addEventListener("click",()=>marcar(tipo));$("acciones").append(b);}
 $("dias").replaceChildren();for(const j of d.local.jornadas)for(const e of j.eventos){const row=document.createElement("div");row.className="mov";row.textContent=tipos[e.tipo]+" · "+new Date(e.fecha).toLocaleTimeString("es-ES");$("dias").append(row);}
}
async function marcar(tipo){
 if(ocupado||!autorizada)return;ocupado=true;actualizar();try{await servicio.marcar(tipo);await dibujar();aviso(tipos[tipo]+" guardado localmente.");}catch(e){cerrar();aviso("No se pudo confirmar: "+fallo(e)+". Los movimientos previos se conservan.");}finally{ocupado=false;actualizar();}
}
$("crear").addEventListener("click",async()=>{
 if(ocupado||cfg||!compatible||!navigator.onLine)return;ocupado=true;actualizar();aviso("Confirma la solicitud del iPhone.");
 try{
  const challenge=crypto.getRandomValues(new Uint8Array(32)),uid=crypto.getRandomValues(new Uint8Array(32));
  const c=await navigator.credentials.create({publicKey:{challenge,rp:{name:"ZX Fichaje · prueba iPhone",id:location.hostname},user:{id:uid,name:"zx-prueba-"+crypto.randomUUID().slice(0,8),displayName:"ZX Fichaje prueba ficticia"},pubKeyCredParams:[{type:"public-key",alg:-7}],authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"required",userVerification:"required"},attestation:"none",timeout:60000}});
  const r=c?.response,j=JSON.parse(new TextDecoder().decode(r.clientDataJSON));
  if(c.type!=="public-key"||j.type!=="webauthn.create"||j.origin!==location.origin||j.challenge!==b64(challenge)||j.crossOrigin===true||r.getPublicKeyAlgorithm()!==-7)throw Error("Credencial no válida");
  const ad=new Uint8Array(r.getAuthenticatorData()),rp=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(location.hostname)));
  if(ad.length<37||(ad[32]&5)!==5||!rp.every((v,i)=>ad[i]===v)||!r.getPublicKey()||!navigator.onLine)throw Error("Credencial no válida");
  // Este emisor es EXCLUSIVO del laboratorio: clave privada temporal, sin servidor ni autoridad real.
  const key=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
  const spki=Array.from(new Uint8Array(await crypto.subtle.exportKey("spki",key.publicKey)));
  const cuenta={entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:crypto.randomUUID(),usuario_id:crypto.randomUUID()};
  const now=Date.now(),p={version:1,emisor:emisorId,audiencia:location.origin,permiso_id:crypto.randomUUID(),cuenta,alcance:"fichaje_local_pruebas",emitido_ms:now,vence_ms:now+86400000,credencial_id:b64(c.rawId),credencial_spki:b64(r.getPublicKey())};
  const d=enc.encode(JSON.stringify(p)),sobre={contenido:b64(d),firma:b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key.privateKey,d))};
  const s={...cuenta,generacion:"alta-ficticia"};
  const registro=crearRegistroVinculado({indexedDB,sesion:()=>s,online:()=>navigator.onLine,leerServidor:async x=>({...x,version:1,leida_en:new Date().toISOString(),cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]})});
  await registro.inicializar();
  const nuevo={cuenta,spki,sobre};
  await guardar(nuevo,now);cfg=nuevo;aviso("Clave preparada. Pulsa Preparar acceso.");
 }catch(e){aviso("No se pudo preparar la prueba: "+fallo(e));}finally{ocupado=false;actualizar();}
});
$("preparar").addEventListener("click",async()=>{
 if(ocupado||!cfg)return;ocupado=true;opciones=null;actualizar();
 try{servicio?.cerrar();servicio=crearRegistroSesionLocal({indexedDB,origen:location.origin,emisorId,claveEmisorSPKI:Uint8Array.from(cfg.spki),avanzarMaximo:crearAvanceRelojIDB({db,almacen:"prueba",clave:"reloj"})});opciones=await servicio.preparar(cfg.sobre,cfg.cuenta);aviso("Pulsa Identificarme antes de 60 segundos.");}catch(e){cerrar();aviso("Acceso no disponible: "+fallo(e));}finally{ocupado=false;actualizar();}
});
$("verificar").addEventListener("click",async()=>{
 if(ocupado||!opciones)return;const p=opciones;opciones=null;ocupado=true;actualizar();aviso("Confirma la solicitud del iPhone.");
 try{const c=await navigator.credentials.get({publicKey:p});await servicio.confirmar(c);autorizada=true;await dibujar();aviso(navigator.onLine?"Identidad comprobada.":"CORRECTO: identidad comprobada sin conexión.");}catch(e){cerrar();aviso("Identidad no comprobada: "+fallo(e));}finally{ocupado=false;actualizar();}
});
$("salir").addEventListener("click",()=>{cerrar();aviso("Sesión cerrada. Los movimientos se conservan.");});
window.addEventListener("online",actualizar);window.addEventListener("offline",actualizar);
(async()=>{try{db=await abrir();cfg=await leer("permiso")??null;compatible=location.protocol==="https:"&&!!(isSecureContext&&window.PublicKeyCredential&&navigator.credentials&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());aviso(compatible?(cfg?"Pulsa Preparar acceso.":"Pulsa Preparar clave de prueba."):"No se ha confirmado un método de identificación compatible.");}catch(e){aviso("No se pudo abrir la prueba: "+fallo(e));}finally{actualizar();}})();
