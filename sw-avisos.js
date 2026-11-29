// ZENTRYX PRO - Service worker de avisos y arranque local V25.
// Solo conserva archivos estáticos de esta versión. No guarda sesiones ni datos de trabajo.
// Los mensajes de pantalla bloqueada no incluyen nombres, horarios ni importes.
"use strict";
const tipos=Object.freeze({
 entrada:"Recuerda fichar la entrada.",
 inicio_comida:"Recuerda fichar el inicio de comida.",
 fin_comida:"Recuerda fichar el fin de comida.",
 salida:"Recuerda fichar la salida.",
 normales:"Tienes un parte semanal pendiente de revisar.",
 extras:"Tienes un informe de horas extra pendiente de revisar.",
 vehiculo_transferido:"Tienes una nueva asignación de vehículo. Consulta Zentryx PRO.",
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

// Arranque sin conexión V3689. Se conserva el mismo registro y las suscripciones Push.
const version="3689";
const prefijo="zx-shell:"+base.href+":";
// Revisión de archivos independiente del número de HTML mientras no se publique.
const cacheNombre=prefijo+version+"-r15-objetivo-cero";
const paginas=["index.html","app.html"].map(p=>new URL(p,base).href);
const recursos=[
 "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
 "manifest.json?v=3550",
 "src/app.js?v=3124&build=20261128propietario",
 "src/core/avisos_dispositivos.js?v=1002",
 "src/core/avisos_transporte.js?v=1003",
 "src/core/backend.js?v=3133&build=20261128cola",
 "src/core/backend_config.js?v=1001",
 "src/core/backend_queue_fix.js?v=1006&build=20261128continuacion",
 "src/core/informes_identidad.js?v=1001",
 "src/core/laboral_core.js?v=1008&build=20260829d",
 "src/core/normativa.js?v=1003&build=20261004h",
 "src/core/offline_inicio.js?v=1001",
 "src/core/security.js?v=3152&build=20260829a",
 "src/core/session.js?v=3159&build=20261128pestanas",
 "src/core/store.js?v=3110&build=20260829a",
 "src/core/vehiculos_odometro.js?v=1001",
 "src/modules/agenda.js?v=3159&build=20261004f",
 "src/modules/almacen.js?v=1013&build=20261004f",
 "src/modules/asistente.js?v=1010&build=20260827d",
 "src/modules/clientes.js?v=3133&build=20261004f",
 "src/modules/config_laboral.js?v=3075&build=20260829i",
 "src/modules/configuracion.js?v=3122&build=20261004e",
 "src/modules/desarrollador.js?v=3127&build=20261003a",
 "src/modules/desarrollador_diagnostico.js?v=1003&build=20260829a",
 "src/modules/desarrollador_patch.js?v=1003&build=20260829a",
 "src/modules/desarrollador_salud.js?v=1001&build=20260805a",
 "src/modules/fichaje.js?v=3170&build=20261129objetivo",
 "src/modules/horas_extra.js?v=3091&build=20261129estado",
 "src/modules/inicio.js?v=3164&build=20261004e",
 "src/modules/manual.js?v=1174&build=20261004j",
 "src/modules/monitor.js?v=3100",
 "src/modules/proyectos.js?v=1169&build=20261004j",
 "src/modules/trabajos.js?v=3245&build=20261004f",
 "src/modules/usuarios.js?v=3175&build=20261004i",
 "src/modules/vehiculos.js?v=3229&build=20261129km",
 "src/ui/avisos_navegacion.js?v=1001",
 "src/ui/layout.js?v=3163&build=20261128avisos"
].map(p=>new URL(p,base).href);
const permitidos=new Set(recursos);
const todos=[...paginas,...recursos];
function valida(r,url){
 if(!r||!r.ok||r.type==="opaque"||r.type==="opaqueredirect"||new URL(r.url||url).origin!==new URL(url).origin)return false;
 const tipo=r.headers.get("content-type")||"";
 return paginas.includes(url)?/text\/html/i.test(tipo):url.includes("manifest.json")?/json/i.test(tipo):/javascript|ecmascript/i.test(tipo);
}
self.addEventListener("install",event=>{
 event.waitUntil((async()=>{
  // Si falta un solo archivo, no activar una versión incompleta.
  const c=await caches.open(cacheNombre);
  try{
   for(const url of todos){
    // El servidor de archivos puede exigir su cookie de acceso. Nunca se envía al CDN.
    const credenciales=new URL(url).origin===base.origin?"same-origin":"omit";
    const r=await fetch(url,{cache:"reload",credentials:credenciales,mode:"cors",redirect:"error"});
    if(!valida(r,url))throw Error("Recurso estático no disponible");
    if(paginas.includes(url)&&!(await r.clone().text()).includes('ZX_VERSION="'+version+'"'))throw Error("Versión HTML distinta");
    await c.put(url,r);
   }
  }catch(e){await caches.delete(cacheNombre);throw e;}
 })());
});
// No se usa skipWaiting ni clients.claim: una ventana anterior conserva su versión.
self.addEventListener("activate",event=>{
 event.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith(prefijo)&&k!==cacheNombre)await caches.delete(k);
 })());
});
function paginaPara(u){
 if(u.origin!==base.origin)return null;
 if(u.pathname===base.pathname)return paginas[0];
 return paginas.find(p=>new URL(p).pathname===u.pathname)||null;
}
async function abrirPagina(req,pagina){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4000);
 try{
  // En línea se conserva la navegación y comprobación de versión normal.
  return await fetch(req,{signal:ctrl.signal});
 }catch(e){
  const c=await caches.open(cacheNombre),r=await c.match(pagina);
  if(r)return r;
  return new Response("Zentryx PRO: abre la aplicación con conexión para preparar el acceso local.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
 }finally{clearTimeout(timer);}
}
self.addEventListener("fetch",event=>{
 const req=event.request;
 if(req.method!=="GET"||req.headers.has("authorization")||req.headers.has("range"))return;
 const u=new URL(req.url);
 if(req.mode==="navigate"){
  const p=paginaPara(u);if(p)event.respondWith(abrirPagina(req,p));return;
 }
 // Coincidencia exacta de ruta y query. No intercepta API, RPC, documentos ni peticiones dinámicas.
 if(!permitidos.has(u.href))return;
 event.respondWith((async()=>{
  const c=await caches.open(cacheNombre),r=await c.match(u.href);
  return r||fetch(req);
 })());
});
