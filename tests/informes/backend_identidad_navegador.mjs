// Navegador real. Solo archivos estáticos y transporte ficticio.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const raiz=new URL("../../",import.meta.url),base="tests/preview/cola-identidad/";
const rutas={"/":base+"index.html","/backend.js":"src/core/backend.js","/prueba.js":base+"prueba.js","/prueba.css":base+"prueba.css"};
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,"http://127.0.0.1").pathname;
 if(req.method!=="GET"||!Object.hasOwn(rutas,p)){res.writeHead(404);res.end();return;}
 try{res.writeHead(200,{"Content-Type":p.endsWith(".js")?"text/javascript; charset=utf-8":p.endsWith(".css")?"text/css; charset=utf-8":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'none'; object-src 'none'","Cache-Control":"no-store"});res.end(await readFile(new URL(rutas[p],raiz)));}catch(_){res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,motor=process.env.ZX_NAVEGADOR||"chromium";
assert.ok(["chromium","webkit"].includes(motor));
const browser=await ({chromium,webkit}[motor]).launch();
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await ctx.route(u=>u.origin!==origin,r=>r.abort());
 const p=await ctx.newPage();await p.goto(origin);await p.locator("#probar").click();await p.waitForFunction(()=>document.documentElement.dataset.estado==="correcto"||document.documentElement.dataset.estado==="fallo");
 assert.equal(await p.locator("#estado").textContent(),"Prueba completada",await p.locator("#detalle").textContent());
 assert.equal(await p.locator("#confirmados").textContent(),"3");assert.equal(await p.locator("#pendientes").textContent(),"1");assert.equal(await p.locator("#resultados li").count(),7);
 const previo=await p.evaluate(()=>localStorage.getItem("zentryx_backend_queue"));
 await p.reload();assert.equal(await p.locator("#estado").textContent(),"Prueba completada");assert.equal(await p.locator("#probar").isDisabled(),true);
 assert.equal(await p.evaluate(()=>localStorage.getItem("zentryx_backend_queue")),previo);
 const otro=await browser.newContext();const q=await otro.newPage();await q.goto(origin);
 await q.evaluate(()=>localStorage.setItem("zentryx_backend_queue",JSON.stringify([{id:"previo",status:"pending",table:"clientes",data:{id:"anterior"}}])));
 await q.reload();assert.equal(await q.locator("#estado").textContent(),"Datos previos conservados");assert.equal(await q.locator("#probar").isDisabled(),true);
 assert.equal(await q.evaluate(()=>JSON.parse(localStorage.getItem("zentryx_backend_queue"))[0].id),"previo");
 await otro.close();await ctx.close();
 console.log("OK: V3132 en navegador real, cambio de trabajador, sesión inválida, recuperación, histórico intacto, recarga y protección de datos previos.");
}finally{await browser.close();await new Promise(r=>server.close(r));}
