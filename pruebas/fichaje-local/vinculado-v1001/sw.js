// ZX Fichaje V1002: solamente recursos públicos de la interfaz.
// No guarda sesiones, credenciales, peticiones RPC ni datos de trabajadores.
const ZX_VERSION="1002",CACHE="zx-fichaje-vinculado-estatico-v"+ZX_VERSION;
const archivos=[
 ["./index.html","text/html"],["./app.mjs?v=1001","javascript"],["./vista.css?v=1001","text/css"],["./config.js?v=1001","javascript"],
 ["./offline.mjs?v=1002","javascript"],["./manifest.webmanifest?v=1002","json"],["./icon.svg?v=1002","image/svg+xml"],
 ["../original-v1001/style.css?v=1001","text/css"],["../original-v1001/motor.mjs","javascript"],["../original-v1001/estado.mjs","javascript"],
 ["../src/core/acceso_historial_pruebas_v1001.mjs?v=1001","javascript"],["../src/core/enlace_registro_pruebas_v1001.mjs","javascript"],
 ["../src/core/adaptador_historial_pruebas_v1001.mjs","javascript"],["../src/core/registro_vinculado_v1001.mjs","javascript"],
 ["../src/core/coordinador_movimientos_v1001.mjs","javascript"],["../src/core/plan_movimientos_v1001.mjs","javascript"]
].map(([p,t])=>[new URL(p,self.registration.scope).href,t]);
const permitidos=new Map(archivos),index=archivos[0][0];
self.addEventListener("install",e=>e.waitUntil((async()=>{
 const respuestas=await Promise.all(archivos.map(async([url,tipo])=>{
  const r=await fetch(url,{cache:"no-store",redirect:"error",credentials:"same-origin"});
  if(!r.ok||r.redirected||r.url!==url||!(r.headers.get("content-type")||"").toLowerCase().includes(tipo))throw Error("ZX_ARCHIVO_NO_VERIFICADO");
  return [url,r];
 }));
 const c=await caches.open(CACHE);
 try{for(const [url,r] of respuestas)await c.put(url,r);}catch(e){await caches.delete(CACHE);throw e;}
 await self.skipWaiting();
})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith("zx-fichaje-vinculado-estatico-v")&&k!==CACHE)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener("fetch",e=>{
 const q=e.request;if(q.method!=="GET")return;
 const url=new URL(q.url);if(url.origin!==self.location.origin)return;
 const destino=q.mode==="navigate"&&(url.href===index||url.href===self.registration.scope)?index:permitidos.has(url.href)?url.href:null;
 if(!destino)return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(destino)||fetch(q);})());
});
