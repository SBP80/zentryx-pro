// Prueba de navegador real: archivos del repositorio, sin sesión ni backend de producción.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const motor=process.env.ZX_NAVEGADOR||"chromium";
assert.ok(["chromium","webkit"].includes(motor));
const raiz=new URL("../../",import.meta.url);
const cdn="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const html=await Promise.all(["app.html","index.html"].map(p=>readFile(new URL(p,raiz),"utf8")));
const rutas=[...new Set(html.flatMap(h=>[...h.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g),...h.matchAll(/<link\b[^>]*rel="manifest"[^>]*href="([^"]+)"/g)].map(m=>m[1])))];
const locales=new Set(["index.html","app.html","sw-avisos.js",...rutas.filter(r=>!r.startsWith("https:")).map(r=>r.split("?")[0])]);
const servidos=new Map();
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1");
 const path=url.pathname.slice(1)||"index.html";
 if(req.method!=="GET"||!locales.has(path)){res.writeHead(404);res.end();return;}
 try{
  const data=await readFile(new URL(path,raiz));
  const tipo=path.endsWith(".js")?"text/javascript":path.endsWith(".json")?"application/json":"text/html";
  res.writeHead(200,{"Content-Type":tipo+"; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"connect-src 'self' https://cdn.jsdelivr.net; worker-src 'self'; object-src 'none'"});
  servidos.set(url.pathname+url.search,(servidos.get(url.pathname+url.search)||0)+1);
  res.end(data);
 }catch(_){res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await ({chromium,webkit}[motor]).launch();
console.log("Motor de prueba:",motor);
try{
 const ctx=await browser.newContext({serviceWorkers:"allow",viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 // No interceptar con Web Inspector los recursos que debe resolver el receptor.
 // El servidor local solo sirve GET de archivos estáticos y su CSP bloquea el backend.
 // Se bloquean los otros orígenes, no los archivos locales ni la biblioteca CDN.
 await ctx.route(u=>u.origin!==origin&&u.origin!==new URL(cdn).origin,route=>route.abort());
 const page=await ctx.newPage();
 page.on("pageerror",e=>console.log("Error de página:",e.name,String(e.message).slice(0,200)));
 page.on("console",m=>{if(m.type()==="warning"||m.type()==="error")console.log("Navegador:",m.text().slice(0,200));});
 ctx.on("serviceworker",w=>console.log("Receptor detectado:",w.url()));
 await page.goto(origin+"/index.html",{waitUntil:"load",timeout:60000});
 const esperado=["app.html","index.html",...rutas].map(p=>new URL(p,origin+"/").href).sort();
 const leer=()=>page.evaluate(async()=>{
  const reg=await navigator.serviceWorker.getRegistration();
  const nombre="zx-shell:"+location.origin+"/:3685";
  const nombres=await caches.keys();
  const c=nombres.includes(nombre)?await caches.open(nombre):null;
  return {activo:reg?.active?.state||null,script:reg?.active?.scriptURL||null,instalando:reg?.installing?.state||null,esperando:reg?.waiting?.state||null,nombres,guardados:c?(await c.keys()).map(x=>x.url).sort():[]};
 });
 const inicial=await leer();
 console.log("Diagnóstico inicial:",JSON.stringify(inicial));
 // Consultar desde Node; no interpretar una Promise pendiente como verdadero.
 const limite=Date.now()+90000;
 let estado=inicial;
 while(Date.now()<limite){
  if(estado.activo==="activated"&&estado.script===origin+"/sw-avisos.js"&&estado.guardados.length===esperado.length&&estado.guardados.every((x,i)=>x===esperado[i]))break;
  await new Promise(r=>setTimeout(r,500));
  estado=await leer();
 }
 assert.equal(estado.activo,"activated",JSON.stringify(estado));
 assert.equal(estado.script,origin+"/sw-avisos.js");
 const final=await leer(),guardados=final.guardados;
 console.log("Diagnóstico final:",JSON.stringify(final));
 console.log("Archivos servidos por el servidor de pruebas:",JSON.stringify([...servidos]));
 assert.deepEqual(guardados,esperado);
 assert.equal(guardados.length,38);
 console.log("OK: 38 recursos reales guardados por el receptor activo.");
 // No hay sesión de prueba ni se introducen credenciales.
 assert.equal(await page.evaluate(()=>window.ZENTRYX_sessionValid()),false);
 await page.close();
 // WebKit Linux: el modo offline del automatizador puede abortar la navegación antes del receptor.
 // El servidor se cierra realmente en ambos motores; Chromium conserva también la emulación offline.
 if(motor==="chromium")await ctx.setOffline(true);
 await new Promise(r=>server.close(r));
 assert.equal(server.listening,false);
 await assert.rejects(fetch(origin+"/index.html?v=3685&t=42"));
 console.log("Servidor detenido y acceso directo imposible; modo de red:",motor==="chromium"?"offline emulado adicional":"servidor detenido; CDN permitido para aislar la navegación local");
 const local=await ctx.newPage();
 const respuesta=await local.goto(origin+"/index.html?v=3685&t=42",{waitUntil:"load",timeout:30000});
 assert.equal(respuesta.status(),200);
 // WebKit no siempre informa el origen del recurso mediante esta API de Playwright.
 console.log("Respuesta desde receptor según Playwright:",respuesta.fromServiceWorker());
 if(motor==="chromium")assert.equal(respuesta.fromServiceWorker(),true);
 assert.equal(await local.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),origin+"/sw-avisos.js");
 assert.equal(await local.evaluate(()=>String(window.ZX_VERSION)),"3685");
 assert.equal(await local.evaluate(()=>typeof window.supabase?.createClient),"function");
 assert.equal(await local.evaluate(()=>window.ZENTRYX_sessionValid()),false);
 assert.match(await local.locator("body").innerText(),/V3685/);
 console.log("OK: apertura desde una página nueva con servidor detenido.");
 await local.goto(origin+"/app.html?v=3685&t=43",{waitUntil:"load",timeout:30000}).catch(e=>{if(!/interrupted|ERR_ABORTED/.test(String(e)))throw e;});
 await local.waitForURL(/index\.html/, {timeout:30000});
 assert.equal(await local.evaluate(()=>window.ZENTRYX_sessionValid()),false);
 console.log("OK: acceso a app sin sesión redirige al acceso normal incluso sin Internet.");
 // Prueba adicional aislada: mismo backend y componentes candidatos, con localStorage
 // del navegador real. Se inyectan los módulos únicamente en el automatizador.
 // No se hace login, no se conecta a Supabase ni se cambia el receptor publicado.
 const backendTexto=await readFile(new URL("src/core/backend.js",raiz),"utf8");
 const estadoTexto=await readFile(new URL("src/core/fichaje_offline_estado.mjs",raiz),"utf8");
 const colaTexto=await readFile(new URL("src/core/fichaje_offline_cola.mjs",raiz),"utf8");
 const preparar=async p=>{
  await p.addScriptTag({content:`window.ZENTRYX={usuarioActual:()=>({id:"ficticio",empresa_id:"empresa-ficticia"})};window.sb=null;window.supabaseClient=null;\n`+backendTexto});
  await p.evaluate(async ({estadoTexto,colaTexto})=>{
   const crear=t=>URL.createObjectURL(new Blob([t],{type:"text/javascript"}));
   const estadoUrl=crear(estadoTexto);
   const colaUrl=crear(colaTexto.replace('"./fichaje_offline_estado.mjs"',JSON.stringify(estadoUrl)));
   window.__pruebaFichaje=await import(colaUrl);
  },{estadoTexto,colaTexto});
 };
 const escribir=async (p,tipo,n,hora)=>{
  return p.evaluate(({tipo,n,hora})=>{
   const uuid=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
   const J=uuid(1),U="ficticio",E="empresa-ficticia",created_at="2026-11-28T"+hora+":00Z";
   const accion={operacion_id:uuid(n),jornada_operacion_id:J,usuario_id:U,tipo,created_at};
   const datos={identidad:{usuario_id:U,empresa_id:E},accion};
   if(tipo==="entrada"){datos.jornada={operacion_id:J,usuario_id:U,fecha:"2026-11-28",entrada:created_at,estado:"abierta",segundos_objetivo:0};datos.entradaAutorizada=true;datos.sinJornadaRemotaVerificada=true;}
   return window.__pruebaFichaje.guardarMovimientoLocal(window.ZENTRYX_BACKEND,datos);
  },{tipo,n,hora});
 };
 await preparar(local);
 assert.equal((await escribir(local,"entrada",2,"07:00")).estado,"dentro");
 assert.equal((await escribir(local,"inicio_descanso",3,"09:00")).estado,"descanso");
 await local.close();
 const nueva=await ctx.newPage();
 await nueva.goto(origin+"/index.html?v=3685&t=44",{waitUntil:"load",timeout:30000});
 await preparar(nueva);
 const lectura=()=>nueva.evaluate(()=>window.__pruebaFichaje.consultarJornadasLocales(window.ZENTRYX_BACKEND,{usuario_id:"ficticio",empresa_id:"empresa-ficticia"}));
 let g=(await lectura())[0];
 assert.equal(g.eventos.length,2);
 assert.equal(g.estado.estado,"descanso");
 for(const [tipo,n,hora,esperado] of [["fin_descanso",4,"09:15","dentro"],["inicio_comida",5,"13:00","comida"],["fin_comida",6,"14:00","dentro"],["salida",7,"16:15","fuera"]]){
  assert.equal((await escribir(nueva,tipo,n,hora)).estado,esperado);
 }
 g=(await lectura())[0];assert.equal(g.eventos.length,6);assert.equal(g.estado.cerrada,true);assert.equal(g.eventos[0].created_at,"2026-11-28T07:00:00Z");
 assert.equal(await nueva.evaluate(()=>window.ZENTRYX_BACKEND.queue.pending().length),6);
 await nueva.reload({waitUntil:"load",timeout:30000});await preparar(nueva);
 g=(await lectura())[0];assert.equal(g.estado.cerrada,true);assert.equal(g.eventos.length,6);
 console.log("OK: seis movimientos persistidos en localStorage real tras cierre y recarga; servidor detenido; sin transporte remoto.");
 await ctx.close();
}finally{await browser.close();if(server.listening)await new Promise(r=>server.close(r));}
