// ZX Fichaje local V1001: solo archivos de aplicación; nunca guarda ni transmite fichajes.
const C="zx-fichaje-local-v1001",F=["./","./index.html","./style.css","./app.mjs","./motor.mjs","./estado.mjs","./manifest.webmanifest","./icon.svg"];
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith("zx-fichaje-local-")&&k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
 if(e.request.method!=="GET"||new URL(e.request.url).origin!==self.location.origin)return;
 const u=new URL(e.request.url);
 if(e.request.mode==="navigate"){e.respondWith(caches.open(C).then(c=>c.match("./index.html")).then(r=>r||fetch(e.request)));return;}
 if(!F.some(f=>new URL(f,self.registration.scope).href===u.href))return;
 e.respondWith(caches.open(C).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));
});