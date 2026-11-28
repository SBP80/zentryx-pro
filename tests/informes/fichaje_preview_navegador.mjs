// Prueba de la página aislada con el motor real y transporte ficticio.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const root=new URL("../../",import.meta.url),dir="tests/preview/fichaje-continuacion/";
const files=new Set(["index.html","prueba.css","prueba.mjs","sw-prueba.js","src/core/backend.js","src/core/backend_queue_fix.js","src/core/fichaje_offline_estado.mjs","src/core/fichaje_offline_continuacion.mjs","src/core/fichaje_offline_cola.mjs","src/core/fichaje_sync_identidad.mjs","src/core/fichaje_offline_laboral.mjs","src/core/fichaje_offline_resumen.mjs","src/core/fichaje_offline_envio.mjs","src/core/fichaje_offline_cierre.mjs","src/core/fichaje_offline_motor.mjs","src/core/fichaje_continuacion_cola.mjs","src/core/fichaje_continuacion_envio.mjs","src/core/fichaje_continuacion_cierre.mjs","src/core/fichaje_offline_controlador.mjs"]);
const server=createServer(async(req,res)=>{const u=new URL(req.url,"http://127.0.0.1"),p=u.pathname.slice(1)||"index.html";if(req.method!=="GET"||!files.has(p)){res.writeHead(404);res.end();return;}try{const data=await readFile(new URL(p.startsWith("src/")?p:dir+p,root));res.writeHead(200,{"content-type":p.endsWith(".html")?"text/html":p.endsWith(".css")?"text/css":"text/javascript","cache-control":"no-store"});res.end(data);}catch(e){res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,motor=process.env.ZX_NAVEGADOR||"chromium",browser=await ({chromium,webkit}[motor]).launch();
try{
 const ctx=await browser.newContext({serviceWorkers:"allow",viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 // En WebKit Linux el emulador puede abortar la navegación antes del receptor.
 // Forzar el indicador offline en ambos motores; los recursos ya están en caché.
 await ctx.addInitScript(()=>{Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>!window.__pruebaOffline});});
 let p=await ctx.newPage();await p.goto(origin+"/index.html");await p.getByText("Prueba preparada",{exact:true}).waitFor({timeout:30000});await p.getByText("En descanso",{exact:true}).waitFor();
 const cambiar=async(p,offline)=>p.evaluate(v=>{window.__pruebaOffline=v;window.dispatchEvent(new Event(v?"offline":"online"));},offline);
 await cambiar(p,true);await p.getByRole("button",{name:"Fin descanso",exact:true}).click();
 assert.equal(await p.locator("#pendientes").innerText(),"1");
 await p.close();p=await ctx.newPage();await p.goto(origin+"/index.html");await p.getByText("Prueba preparada",{exact:true}).waitFor();await cambiar(p,true);
 assert.equal(await p.locator("#estado").innerText(),"Trabajando");
 for(const nombre of ["Inicio comida","Fin comida","Salida"])await p.getByRole("button",{name:nombre,exact:true}).click();
 assert.equal(await p.locator("#pendientes").innerText(),"4");assert.equal(await p.locator("#remotos").innerText(),"2");
 await p.reload();await p.getByText("Prueba preparada",{exact:true}).waitFor();await cambiar(p,false);
 await p.getByRole("button",{name:"Confirmar pendientes de prueba"}).click();
 await p.getByText("Confirmación de prueba completada",{exact:true}).waitFor();
 assert.equal(await p.locator("#pendientes").innerText(),"0");assert.equal(await p.locator("#remotos").innerText(),"6");assert.equal(await p.locator("#historial div").count(),6);
 console.log("OK: pantalla móvil, continuación y recarga, cuatro pendientes confirmados, seis movimientos sin duplicados.");
 await ctx.close();
}finally{await browser.close();await new Promise(r=>server.close(r));}
