// ZX Fichaje V1002. Preparación de la interfaz sin conexión.
const aviso=document.getElementById("offline");
let lista=false;
function pintar(){
 aviso.textContent=lista?(navigator.onLine?"Interfaz preparada para abrir sin conexión.":"Interfaz sin conexión. Para iniciar una sesión nueva necesitas Internet."):"Apertura sin conexión todavía no confirmada.";
}
window.addEventListener("online",pintar);window.addEventListener("offline",pintar);
(async()=>{
 try{
  if(!navigator.serviceWorker)throw Error("No disponible");
  await navigator.serviceWorker.register("./sw.js?v=1002",{scope:"./",updateViaCache:"none"});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener("controllerchange",r,{once:true}));
  // Comprobar la versión activa; no afirmar disponibilidad por un worker antiguo.
  const c=navigator.serviceWorker.controller;
  if(!c||!c.scriptURL.endsWith("/sw.js?v=1002"))throw Error("Versión no confirmada");
  lista=true;
 }catch{}finally{pintar();}
})();
