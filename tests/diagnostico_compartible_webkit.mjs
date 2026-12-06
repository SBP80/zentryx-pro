import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {webkit} from "playwright";
const file=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const dev=file("src/modules/desarrollador_diagnostico.js"),core=file("src/core/diagnostico_dispositivo.mjs");
assert.match(dev,/const VERSION="1004"/);
const app=file("app.html"),index=file("index.html");
assert.match(app,/window.ZX_VERSION="3681"/);assert.match(index,/const ZX_VERSION="3681"/);assert.match(index,/const ZX_APP_VERSION="3681"/);
assert.match(app,/desarrollador_diagnostico.js\?v=1004/);
const html='<!doctype html><meta charset="utf-8"><title>Zentryx PRO V3681 · Pruebas</title><div id="app"></div><script src="/fixture.js"></script><script src="/src/modules/desarrollador_diagnostico.js?v=1004"></script>';
const fixture='window.ZX_VERSION="3681";window.ZENTRYX_BACKEND_CONFIG={url:"https://vgjojudvojnhmnmmlhnz.supabase.co",publishableKey:"SECRETO_FICTICIO"};window.sb={supabaseUrl:"https://vgjojudvojnhmnmmlhnz.supabase.co",from(){throw Error("No consultar servidor")}};window.ZENTRYX_BACKEND={status:()=>({version:"3123",online:true,pending:2,meta:{error:"DATO_PRIVADO"}})};window.ZX_desarrollador=()=>{document.getElementById("app").innerHTML=\'<div class="zx_dev_grid"></div>\';};Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>{window.copiado=t}}});localStorage.setItem("zentryx_session","{\\\"nombre\\\":\\\"PERSONA_FICTICIA\\\"}");';
const server=createServer((req,res)=>{
 const p=new URL(req.url,"http://localhost").pathname;
 const archivos={"/":html,"/fixture.js":fixture,"/src/modules/desarrollador_diagnostico.js":dev,"/src/core/diagnostico_dispositivo.mjs":core};
 if(!Object.hasOwn(archivos,p)){res.writeHead(404);return res.end();}
 res.writeHead(200,{"Content-Type":p==="/"?"text/html":"application/javascript","Cache-Control":"no-store"});res.end(archivos[p]);
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
 browser=await webkit.launch();
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const externos=[];await context.route("**/*",route=>{if(new URL(route.request().url()).origin!==origin){externos.push(route.request().url());return route.abort();}return route.continue();});
 const page=await context.newPage();await page.goto(origin);
 assert.equal(await page.locator(".zx_diag_compartir").count(),0);
 await page.evaluate(()=>window.ZX_desarrollador());
 await page.locator(".zx_diag_compartir").waitFor();
 // Esperar las dos llamadas de mejora del panel antes de accionar su tarjeta.
 await page.waitForTimeout(600);
 await page.locator(".zx_diag_compartir").click();
 const value=await page.locator(".zx_diag_informe").inputValue(),r=JSON.parse(value);
 assert.equal(r.version_app,"3681");assert.equal(r.entorno_estado,"coincide");assert.equal(r.pendientes,2);
 assert.ok(!/SECRETO_FICTICIO|DATO_PRIVADO|PERSONA_FICTICIA|supabase\.co/.test(value));
 assert.equal(await page.evaluate(()=>window.copiado),undefined);
 await page.locator(".zx_diag_copiar").click();await page.waitForFunction(()=>typeof window.copiado==="string");
 assert.equal(await page.evaluate(()=>window.copiado),value);assert.deepEqual(externos,[]);
 console.log("OK WebKit: informe real del panel, sin datos personales ni red externa, copia explícita");
 await context.close();
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
