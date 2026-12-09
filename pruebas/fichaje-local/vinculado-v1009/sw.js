// ZX Fichaje V1009: solamente recursos públicos de la interfaz.
// No guarda sesiones, credenciales, peticiones RPC ni datos de trabajadores.
const ZX_VERSION="1009",CACHE="zx-fichaje-vinculado-v1009-estatico-v"+ZX_VERSION+"-acceso-online";
const archivos=[
 ["./index.html","text/html"],["./app.mjs?v=1009","javascript"],["./vista.css?v=1009","text/css"],["./config.js?v=1009","javascript"],
 ["./offline.mjs?v=1009","javascript"],["./manifest.webmanifest?v=1009","json"],["./icon.svg?v=1009","image/svg+xml"],
 ["../original-v1001/style.css?v=1001","text/css"],["../original-v1001/motor.mjs","javascript"],["../original-v1001/estado.mjs","javascript"],
 ["../src/core/acceso_historial_pruebas_v1007.mjs","javascript"],["../src/core/enlace_registro_pruebas_v1007.mjs","javascript"],
 ["../src/core/adaptador_historial_pruebas_v1001.mjs","javascript"],["../src/core/registro_vinculado_v1001.mjs","javascript"],
 ["../src/core/recuperacion_local_v1007.mjs","javascript"],["../src/core/plan_movimientos_v1001.mjs","javascript"],
 ["../src/core/acceso_v1007.mjs?v=1009","javascript"],
 ["../src/core/cliente_permiso_local_v1001.mjs","javascript"],
 ["../src/core/acceso_permiso_guardado_v1001.mjs","javascript"],
 ["../src/core/almacen_permiso_local_v1001.mjs","javascript"],
 ["../src/core/permiso_local_v1001.mjs","javascript"],
 ["../src/core/registro_sesion_local_v1001.mjs","javascript"],
 ["../src/core/sesion_local_persistente_v1001.mjs","javascript"],
 ["../src/core/sesion_local_v1001.mjs","javascript"],
 ["../src/core/verificador_presencia_local_v1001.mjs","javascript"],
 ["../src/core/reloj_persistente_v1001.mjs","javascript"]
].map(([p,t])=>[new URL(p,self.registration.scope).href,t]);
const permitidos=new Map(archivos),index=archivos[0][0];
// Solo rutas de entrada de esta aplicación; los parámetros no forman parte del HTML estático.
const rutasEntrada=new Set([new URL(index).pathname,new URL(self.registration.scope).pathname]);
// Verificar recursos reales, no solo el estado del controlador.
let preparando=null;
async function comprobar(){
 const c=await caches.open(CACHE);
 const claves=await c.keys();
 if(claves.length!==archivos.length)return false;
 for(const [url,tipo] of archivos){
  const r=await c.match(url);
  if(!r?.ok||!(r.headers.get("content-type")||"").toLowerCase().includes(tipo))return false;
 }
 return true;
}
async function preparar(){
 if(preparando)return preparando;
 preparando=(async()=>{
  if(await comprobar())return true;
  const respuestas=await Promise.all(archivos.map(async([url,tipo])=>{
   const r=await fetch(url,{cache:"no-store",redirect:"error",credentials:"same-origin"});
   if(!r.ok||r.redirected||r.url!==url||!(r.headers.get("content-type")||"").toLowerCase().includes(tipo))throw Error("ZX_ARCHIVO_NO_VERIFICADO");
   return [url,r];
  }));
  const c=await caches.open(CACHE);
  for(const q of await c.keys())if(!permitidos.has(q.url))await c.delete(q);
  for(const [url,r] of respuestas)await c.put(url,r);
  if(!await comprobar())throw Error("ZX_CACHE_INCOMPLETA");
  return true;
 })().finally(()=>{preparando=null;});
 return preparando;
}
self.addEventListener("install",e=>e.waitUntil((async()=>{await preparar();await self.skipWaiting();})()));
self.addEventListener("message",e=>{
 if(e.data?.tipo!=="ZX_COMPROBAR_CACHE"||!e.ports?.[0])return;
 const port=e.ports[0];
 e.waitUntil((async()=>{
  let lista=false;
  try{lista=await comprobar();if(!lista&&e.data.reparar===true)lista=await preparar();}catch{}
  port.postMessage({version:ZX_VERSION,lista,recursos:lista?archivos.map(x=>x[0]):[]});
 })());
});
self.addEventListener("activate",e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith("zx-fichaje-vinculado-v1009-estatico-v")&&k!==CACHE)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener("fetch",e=>{
 const q=e.request;if(q.method!=="GET")return;
 const url=new URL(q.url);if(url.origin!==self.location.origin)return;
 const navegacion=q.mode==="navigate"||q.destination==="document";
 const destino=navegacion?(rutasEntrada.has(url.pathname)?index:null):permitidos.has(url.href)?url.href:null;
 if(!destino)return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(destino)||fetch(q);})());
});
