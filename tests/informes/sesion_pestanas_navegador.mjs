// V1001 - Dos páginas reales con el mismo almacenamiento, sin servicios externos.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const js=await readFile(new URL("../../src/core/session.js",import.meta.url));
const html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prueba de sesión</title><script src="/version.js"></script><script src="/session.js?v=3159"></script><body>Prueba ficticia</body></html>';
const server=createServer((req,res)=>{
 const path=new URL(req.url,"http://127.0.0.1").pathname;
 const headers={"Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; script-src 'self'; connect-src 'none'; object-src 'none'"};
 if(path==="/version.js"){res.writeHead(200,{...headers,"Content-Type":"text/javascript"});res.end('window.ZX_VERSION="3688";');}
 else if(path==="/session.js"){res.writeHead(200,{...headers,"Content-Type":"text/javascript"});res.end(js);}
 else if(["/prueba.html","/app.html","/index.html"].includes(path)){res.writeHead(200,{...headers,"Content-Type":"text/html; charset=utf-8"});res.end(html);}
 else{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,motor=process.env.ZX_NAVEGADOR||"chromium";
assert.ok(["chromium","webkit"].includes(motor));
const A={id:"ficticio-a",usuario:"a",empresa_id:"empresa-a",rol:"Usuario"};
const B={id:"ficticio-b",usuario:"b",empresa_id:"empresa-b",rol:"Usuario"};
const browser=await ({chromium,webkit}[motor]).launch();
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await ctx.route(u=>u.origin!==origin,r=>r.abort());
 const login=await ctx.newPage();await login.goto(origin+"/prueba.html");
 assert.equal(await login.evaluate(u=>window.ZENTRYX_createSession(u),A),true);
 const app=await ctx.newPage();await app.goto(origin+"/app.html");
 assert.equal(await app.evaluate(()=>window.ZENTRYX_sessionValid()),true);
 const a=await app.evaluate(()=>{window.__montajeAnterior="a";return window.ZENTRYX_readSession().session_id;});
 // Actividad normal en otra página: mantener la identidad y no recargar.
 assert.equal(await login.evaluate(()=>window.ZENTRYX_updateActivity(true)),true);
 assert.equal(await app.evaluate(()=>window.ZENTRYX_readSession().session_id),a);
 assert.equal(await app.evaluate(()=>window.__montajeAnterior),"a");
 // Nuevo login: el navegador recibe el evento de storage de verdad.
 const nav=app.waitForEvent("framenavigated",{predicate:f=>f===app.mainFrame()&&f.url().includes("/app.html?"),timeout:15000});
 assert.equal(await login.evaluate(u=>window.ZENTRYX_createSession(u),B),true);
 await nav;await app.waitForFunction(()=>window.ZENTRYX_readSession?.()?.id==="ficticio-b"&&window.ZENTRYX_sessionValid?.()===true);
 assert.equal(await app.evaluate(()=>window.__montajeAnterior),undefined);
 const b=await app.evaluate(()=>{window.__montajeAnterior="b";return window.ZENTRYX_readSession().session_id;});
 assert.notEqual(a,b);
 assert.equal(await login.evaluate(()=>window.ZENTRYX_readSession().id),B.id);
 // Una nueva sesión del mismo trabajador también exige un documento nuevo.
 const nav2=app.waitForEvent("framenavigated",{predicate:f=>f===app.mainFrame()&&f.url().includes("/app.html?"),timeout:15000});
 assert.equal(await login.evaluate(u=>window.ZENTRYX_createSession(u),B),true);
 const b2=await login.evaluate(()=>window.ZENTRYX_readSession().session_id);
 await nav2;await app.waitForFunction(id=>window.ZENTRYX_readSession?.()?.session_id===id&&window.ZENTRYX_sessionValid?.()===true,b2);
 assert.notEqual(b,b2);assert.equal(await app.evaluate(()=>window.__montajeAnterior),undefined);
 // Logout en otra página: dejar el documento antiguo y conservar pendientes.
 const cola='[{"id":"ficticio-pendiente"}]';await login.evaluate(x=>localStorage.setItem("zentryx_backend_queue",x),cola);
 const salida=app.waitForURL(/\/index\.html\?/, {timeout:15000});
 await login.evaluate(()=>window.ZENTRYX_logout());await salida;
 assert.equal(await app.evaluate(()=>window.ZENTRYX_sessionValid()),false);
 assert.equal(await app.evaluate(()=>localStorage.getItem("zentryx_backend_queue")),cola);
 await ctx.close();
 console.log("OK: V3159 con dos pestañas reales, recarga al cambiar identidad y sesión, actividad normal y logout sin borrar pendientes.");
}finally{await browser.close();await new Promise(r=>server.close(r));}
