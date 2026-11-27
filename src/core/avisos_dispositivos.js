// ZENTRYX PRO - Registro de dispositivos Web Push V1001.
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
   return {ok:true,simulacion:t.simulacion===true};
  }finally{ocupado=false;}
 }
 async function desactivar(){
  if(ocupado||!vigente())throw Error("Registro no disponible.");
  ocupado=true;
  try{
   const sub=await reg.pushManager.getSubscription();
   if(!sub)return {ok:true,sinSuscripcion:true};
   // Primero detener el envío en servidor. No declarar baja si falla.
   const r=await t.revocar({endpoint:sub.endpoint});
   if(r?.ok!==true||!vigente())throw Error("No se ha confirmado la baja del dispositivo.");
   if(!await sub.unsubscribe())throw Error("La baja del servidor está guardada. Revisa el permiso del dispositivo.");
   return {ok:true};
  }finally{ocupado=false;}
 }
 return Object.freeze({activar,desactivar,get permiso(){return window.Notification.permission;},get ocupado(){return ocupado;}});
}
window.ZX_AVISOS_DISPOSITIVOS=Object.freeze({compatible,preparar,disponible:()=>!!transporte()});
})();
