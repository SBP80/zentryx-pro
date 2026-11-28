// Zentryx PRO - Preparación de arranque local V1001. No solicita permisos Push.
(function(){
"use strict";
async function preparar(){
 if(!window.isSecureContext||!navigator.serviceWorker||navigator.onLine===false)return;
 try{
  const scope=new URL("./",location.href).href,url=new URL("sw-avisos.js",scope).href;
  const previo=await navigator.serviceWorker.getRegistration(scope);
  if(previo&&(previo.scope!==scope||[previo.active,previo.waiting,previo.installing].some(w=>w&&w.scriptURL!==url)))return;
  await navigator.serviceWorker.register(url,{scope,updateViaCache:"none"});
 }catch(_){console.warn("Zentryx: preparación sin conexión pendiente.");}
}
if(document.readyState==="complete")preparar();else window.addEventListener("load",preparar,{once:true});
})();
