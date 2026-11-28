// ZENTRYX PRO - Registro de dispositivos Web Push V1002.
// Sin transporte autenticado no se solicita permiso ni se registra el service worker.
// preparar() se llama antes de mostrar el botón. activar() debe llamarse directamente
// desde el toque del trabajador, sin esperar otras operaciones asíncronas.
(function(){
"use strict";
function sesion(){try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}");}catch(_){return {};}}
function marca(){const s=sesion();return JSON.stringify([String(s.id||""),String(s.empresa_id||"")]);}
function transporte(){const t=window.ZX_AVISOS_DISPOSITIVOS_TRANSPORTE;return t&&typeof t.configuracion==="function"&&typeof t.registrar==="function"&&typeof t.revocar==="function"?t:null;}
function clave(v){
 if(typeof v!=="string"||!/^[A-Za-z0-9_-]{87}$/.test(v))throw Error("Clave pública de avisos no válida.");
 const b=Uint8Array.from(atob(v.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
 if(b.length!==65||b[0]!==4)throw Error("Clave pública de avisos no válida.");
 return b;
}
function compatible(){
 return window.isSecureContext===true&&!!navigator.serviceWorker&&typeof window.PushManager!=="undefined"&&typeof window.Notification!=="undefined";
}
// Constancia local no autoritativa: no contiene tokens, URL ni claves del dispositivo.
// Su única finalidad es no volver a pedir identificación al consultar la pantalla.
const constanciaKey="zx_avisos_registro_local_v1";
function leerConstancia(){try{return JSON.parse(localStorage.getItem(constanciaKey)||"null");}catch(_){return null;}}
function quitarConstancia(m){try{if(leerConstancia()?.cuenta===m)localStorage.removeItem(constanciaKey);}catch(_){}}
function sesionVigente(){const s=sesion();return !!s.id&&!!s.empresa_id&&(typeof window.ZENTRYX_sessionValid!=="function"||window.ZENTRYX_sessionValid());}
async function huella(sub){
 if(!sub||typeof window.crypto?.subtle?.digest!=="function")return null;
 const j=sub.toJSON();
 if(typeof j?.endpoint!=="string"||typeof j.keys?.p256dh!=="string"||typeof j.keys?.auth!=="string")return null;
 const bytes=new TextEncoder().encode(JSON.stringify([j.endpoint,j.keys.p256dh,j.keys.auth]));
 const hash=await window.crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
async function guardarConstancia(sub,m){
 try{
  const h=await huella(sub),ahora=Date.now();
  const exp=sub.expirationTime;
  const vence=Math.min(ahora+30*86400000,exp==null?Infinity:exp);
  if(!h||!Number.isFinite(vence)||vence<=ahora||marca()!==m||!sesionVigente())return;
  localStorage.setItem(constanciaKey,JSON.stringify({cuenta:m,huella:h,confirmada:ahora,vence}));
 }catch(_){}
}
async function estadoRegistroLocal(){
 try{
  if(!compatible()||window.Notification.permission!=="granted"||!sesionVigente())return null;
  const m=marca(),c=leerConstancia(),ahora=Date.now();
  if(!c||c.cuenta!==m||!Number.isFinite(c.confirmada)||!Number.isFinite(c.vence)||c.confirmada>ahora||c.vence<=ahora||c.vence>c.confirmada+30*86400000||!(/^[a-f0-9]{64}$/).test(c.huella))return null;
  const url=new URL("./sw-avisos.js",location.href),scope=new URL("./",location.href).href;
  const reg=await navigator.serviceWorker.getRegistration(scope);
  if(reg?.scope!==scope||reg.active?.scriptURL!==url.href||!reg.pushManager)return null;
  const sub=await reg.pushManager.getSubscription();
  if(!sub||(sub.expirationTime!=null&&sub.expirationTime<=Date.now()))return null;
  const h=await huella(sub);
  if(!h||h!==c.huella||marca()!==m||!sesionVigente()||window.Notification.permission!=="granted"||leerConstancia()?.huella!==h)return null;
  return {confirmada:c.confirmada,vence:c.vence};
 }catch(_){return null;}
}
async function preparar(){
 const t=transporte(),s=sesion(),m=marca();
 if(!t||!s.id||!s.empresa_id)throw Error("Registro de avisos todavía no conectado.");
 if(!compatible())throw Error("Abre Zentryx PRO desde la pantalla de inicio en un navegador compatible.");
 const c=await t.configuracion();
 if(marca()!==m||transporte()!==t)throw Error("La sesión ha cambiado.");
 if(c?.habilitado!==true||String(c.usuario_id)!==String(s.id)||String(c.empresa_id)!==String(s.empresa_id))throw Error("Registro de avisos no autorizado.");
 const key=clave(c.clave_publica);
 const url=new URL("./sw-avisos.js",location.href),scope=new URL("./",location.href).href;
 const previo=await navigator.serviceWorker.getRegistration(scope);
 if(previo&&previo.scope===scope&&[previo.active,previo.waiting,previo.installing].some(w=>w&&w.scriptURL!==url.href))throw Error("Existe otro receptor de avisos. No se modificará.");
 if(marca()!==m||transporte()!==t)throw Error("La sesión ha cambiado.");
 const reg=await navigator.serviceWorker.register(url.href,{scope,updateViaCache:"none"});
 // No esperar navigator.serviceWorker.ready indefinidamente en un dispositivo.
 if(reg.scope!==scope||!reg.active||reg.active.scriptURL!==url.href||!reg.pushManager)throw Error("Receptor preparado. Vuelve a abrir la pantalla de avisos.");
 if(marca()!==m||transporte()!==t)throw Error("La sesión ha cambiado.");
 let ocupado=false;
 function vigente(){return marca()===m&&transporte()===t;}
 async function activar(){
  if(ocupado||!vigente())throw Error("Registro no disponible.");
  if(window.Notification.permission==="denied")throw Error("Permiso denegado. Revísalo en Ajustes del dispositivo.");
  ocupado=true;
  let sub=null;
  try{
   // Llamada directa durante el toque. subscribe solicita el permiso cuando procede.
   // No esperar getSubscription ni una llamada remota antes de subscribe.
   sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   if(!vigente())throw Error("La sesión ha cambiado.");
   const json=sub.toJSON();
   const r=await t.registrar({suscripcion:json});
   if(!vigente()||r?.ok!==true||String(r.usuario_id)!==String(s.id)||String(r.empresa_id)!==String(s.empresa_id))throw Error("El servidor no ha confirmado el dispositivo.");
   if(t.simulacion!==true)await guardarConstancia(sub,m);
   return {ok:true,simulacion:t.simulacion===true};
  }finally{ocupado=false;}
 }
 async function desactivar(){
  if(ocupado||!vigente())throw Error("Registro no disponible.");
  ocupado=true;
  try{
   const sub=await reg.pushManager.getSubscription();
   if(!sub){quitarConstancia(m);return {ok:true,sinSuscripcion:true};}
   // Primero detener el envío en servidor. No declarar baja si falla.
   const r=await t.revocar({endpoint:sub.endpoint});
   if(r?.ok!==true||!vigente())throw Error("No se ha confirmado la baja del dispositivo.");
   quitarConstancia(m);
   if(!await sub.unsubscribe())throw Error("La baja del servidor está guardada. Revisa el permiso del dispositivo.");
   return {ok:true};
  }finally{ocupado=false;}
 }
 return Object.freeze({activar,desactivar,get permiso(){return window.Notification.permission;},get ocupado(){return ocupado;}});
}
window.ZX_AVISOS_DISPOSITIVOS=Object.freeze({compatible,preparar,estadoRegistroLocal,disponible:()=>!!transporte()});
})();
