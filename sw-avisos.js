// ZENTRYX PRO - Service worker de avisos V2.
// No intercepta peticiones ni guarda archivos, sesiones o datos de trabajo.
// Los mensajes de pantalla bloqueada no incluyen nombres, horarios ni importes.
"use strict";
const tipos=Object.freeze({
 entrada:"Recuerda fichar la entrada.",
 inicio_comida:"Recuerda fichar el inicio de comida.",
 fin_comida:"Recuerda fichar el fin de comida.",
 salida:"Recuerda fichar la salida.",
 normales:"Tienes un parte semanal pendiente de revisar.",
 extras:"Tienes un informe de horas extra pendiente de revisar.",
 prueba:"Notificación de prueba de Zentryx PRO."
});
const base=new URL(self.registration.scope);
const inicio=new URL("index.html",base).href;
function aviso(event){
 let p=null;
 try{p=event.data?.json();}catch(_){}
 const tipo=p&&typeof p.tipo==="string"&&Object.hasOwn(tipos,p.tipo)?p.tipo:null;
 const id=p&&typeof p.id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(p.id)?p.id:null;
 // Safari requiere una notificación visible al recibir push, incluso si el contenido
 // es incompleto. Nunca mostrar texto o URLs arbitrarios del mensaje recibido.
 return {body:tipo?tipos[tipo]:"Abre Zentryx PRO para consultar tus avisos.",
   tag:"zx-aviso-"+(id||"general"),data:{tipo:tipo||"general"}};
}
self.addEventListener("push",event=>{
 event.waitUntil(self.registration.showNotification("Zentryx PRO",aviso(event)));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const ventanas=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  for(const cliente of ventanas){
   try{
    const u=new URL(cliente.url);
    if(u.origin===base.origin&&(u.pathname===new URL("app.html",base).pathname||u.pathname===new URL("index.html",base).pathname||u.pathname===base.pathname)&&typeof cliente.focus==="function"){
      await cliente.focus();
      // Solo un aviso de navegación, nunca una orden de cambiar de módulo.
      if(u.pathname===new URL("app.html",base).pathname&&["entrada","inicio_comida","fin_comida","salida"].includes(event.notification.data?.tipo)&&typeof cliente.postMessage==="function"){
        try{cliente.postMessage({tipo:"zx-aviso-fichaje"});}catch(_){}
      }
      return;
    }
   }catch(_){}
  }
  // Abrir el acceso normal, nunca saltar la comprobación de sesión.
  if(typeof self.clients.openWindow==="function")await self.clients.openWindow(inicio);
 })());
});
