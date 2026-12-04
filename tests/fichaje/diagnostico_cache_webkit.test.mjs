// Diagnóstico independiente: sin autenticación, interceptores ni datos reales.
// Compara CacheStorage de página y Service Worker antes y después de reiniciar.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {webkit} from "playwright";
const base=resolve("pruebas/fichaje-local");
const permitidos=new Set(["vinculado-v1001/index.html","vinculado-v1001/app.mjs","vinculado-v1001/vista.css","vinculado-v1001/config.js","vinculado-v1001/sw.js","vinculado-v1001/offline.mjs","vinculado-v1001/manifest.webmanifest","vinculado-v1001/icon.svg","original-v1001/style.css","original-v1001/motor.mjs","original-v1001/estado.mjs",...["acceso_historial_pruebas","enlace_registro_pruebas","adaptador_historial_pruebas","registro_vinculado","coordinador_movimientos","plan_movimientos"].map(n=>"src/core/"+n+"_v1001.mjs")]);
let red=true,peticiones=[];
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1"),path=url.pathname.slice(1);
 peticiones.push({ruta:url.pathname+url.search,red});
 if(!red){res.destroy();return;}
 if(!permitidos.has(path)){res.writeHead(404);return res.end();}
 try{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type",path.endsWith(".html")?"text/html; charset=utf-8":path.endsWith(".css")?"text/css; charset=utf-8":path.endsWith(".webmanifest")?"application/manifest+json":path.endsWith(".svg")?"image/svg+xml":"text/javascript; charset=utf-8");
  res.end(await readFile(join(base,path)));
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,url=origin+"/vinculado-v1001/index.html",dir=await mkdtemp(join(tmpdir(),"zx-cache-diagnostico-"));
let context;
async function lanzar(){
 context=await webkit.launchPersistentContext(dir,{headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const p=context.pages()[0]||await context.newPage();
 p.on("pageerror",e=>console.log("Error página:",e.message));p.on("console",m=>console.log("Consola:",m.type(),m.text()));
 p.on("requestfailed",q=>console.log("Petición fallida:",new URL(q.url()).pathname,q.failure()?.errorText));
 return p;
}
async function datos(p){
 return p.evaluate(async()=>{
  const regs=await navigator.serviceWorker.getRegistrations();
  const nombres=await caches.keys(),cache={};
  for(const n of nombres)cache[n]=(await (await caches.open(n)).keys()).map(q=>new URL(q.url).pathname+new URL(q.url).search);
  const c=navigator.serviceWorker.controller;
  const respuesta=c?await new Promise(resolve=>{
   const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();resolve("SIN_RESPUESTA");},3000);
   ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(e.data);};
   try{c.postMessage({tipo:"ZX_COMPROBAR_CACHE",reparar:false},[ch.port2]);}catch(e){clearTimeout(timer);resolve(String(e));}
  }):null;
  return {estado:document.getElementById("offline")?.textContent,online:navigator.onLine,controller:c?.scriptURL??null,registros:regs.map(r=>({scope:r.scope,active:r.active?.state,script:r.active?.scriptURL,installing:r.installing?.state,waiting:r.waiting?.state})),cache,respuesta};
 });
}
async function comprobar(p,nombre){
 try{await p.waitForFunction(()=>document.getElementById("offline")?.textContent.includes("Interfaz preparada"),null,{timeout:20000});}
 catch(e){console.log(nombre,JSON.stringify(await datos(p)));throw e;}
 const d=await datos(p);console.log(nombre,JSON.stringify(d));assert.equal(d.respuesta?.lista,true);
 assert.equal(d.respuesta?.recursos?.length,16);
 assert.equal(d.cache["zx-fichaje-vinculado-estatico-v1004"]?.length,16);
}
try{
 let p=await lanzar();await p.goto(url);await comprobar(p,"Primera carga online");
 red=false;await p.reload();await p.locator("#login").waitFor({state:"visible"});const d=await datos(p);console.log("Recarga con servidor no disponible",JSON.stringify(d));assert.equal(d.respuesta?.lista,true);assert.equal(await p.locator("#registro").isVisible(),false);
 // Navegación real (no recarga), con parámetros y la misma ruta autorizada.
 const nueva=await context.newPage();await nueva.goto(url+"?zx_prueba=1");await nueva.locator("#login").waitFor({state:"visible"});assert.equal(new URL(nueva.url()).search,"?zx_prueba=1");assert.equal((await datos(nueva)).respuesta?.lista,true);assert.equal(await nueva.locator("#registro").isVisible(),false);await nueva.close();console.log("OK navegación con query y servidor desconectado");
 await context.close();context=null;
 p=await lanzar();await p.goto(url);await p.locator("#login").waitFor({state:"visible"});const r=await datos(p);console.log("Reinicio con servidor no disponible",JSON.stringify(r));assert.equal(r.respuesta?.lista,true);assert.equal(await p.locator("#registro").isVisible(),false);
 red=true;await comprobar(p,"Reconexión");
}finally{
 console.log("Solicitudes recibidas:",JSON.stringify(peticiones));
 if(context)await context.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});
}
