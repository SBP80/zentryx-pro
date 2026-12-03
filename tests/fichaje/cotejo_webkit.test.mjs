// V1008: navegador WebKit real con datos ficticios y red simulada.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {webkit} from "playwright";
const base=resolve("pruebas/firma-jornada"),root=resolve("src/core");
const types={html:"text/html; charset=utf-8",js:"text/javascript; charset=utf-8",mjs:"text/javascript; charset=utf-8"};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,"http://127.0.0.1").pathname;
  res.setHeader("Cache-Control","no-store");
  if(path==="/config.js"){res.setHeader("Content-Type",types.js);res.end('window.ZX_FIRMA_PRUEBAS_CONFIG={clavePublica:"sb_publishable_fixture"};');return;}
  const source=path==="/"?join(base,"index.html"):path==="/firma-pruebas.js"?join(base,"firma-pruebas.js"):path.startsWith("/src/core/")?join(root,path.slice(10)):null;
  if(!source||!source.startsWith(root)&&!source.startsWith(base)){res.writeHead(404);res.end();return;}
  res.setHeader("Content-Type",types[source.split(".").pop()]);
  res.end(await readFile(source));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port;
const dir=await mkdtemp(join(tmpdir(),"zx-webkit-"));
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fixture={exportado_en:"2026-12-03T18:00:00.000Z",version:1,zona:"Europe/Madrid",origen:"zx_fichaje_local_provisional",jornadas:["2026-11-30","2026-12-01","2026-12-02","2026-12-03"].map((fecha,i)=>({id:id(i*3+1),fecha,festivo:false,eventos:[{id:id(i*3+2),tipo:"entrada",fecha:fecha+"T07:00:00.000Z"},{id:id(i*3+3),tipo:"salida",fecha:fecha+"T17:00:00.000Z"}]}))};
let context,calls=0,writes=0,owner=id(99),fail=false;
const cors={"access-control-allow-origin":url,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"apikey, authorization, content-type, accept","content-type":"application/json"};
async function launch(){
 context=await webkit.launchPersistentContext(dir,{headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await context.route("https://vgjojudvojnhmnmmlhnz.supabase.co/**",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:cors});
  if(req.method()!=="POST")throw Error("Método inesperado");
  const b=req.postDataJSON();let data;
  if(u.pathname==="/auth/v1/token")data={user:{id:owner,is_anonymous:false,role:"authenticated"},access_token:"a.b.c",expires_in:3600};
  else if(u.pathname.endsWith("/zx_firma_contexto_v2"))data={version:2,fecha:b.p_fecha,jornadas:[{id:1,estado:"cerrada",segundos_trabajados:36000,segundos_objetivo:28800,segundos_extra:7200}],fichajes:[{tipo:"entrada",jornada_id:1,created_at:b.p_fecha+"T07:00:00Z"},{tipo:"salida",jornada_id:1,created_at:b.p_fecha+"T17:00:00Z"}]};
  else if(u.pathname.endsWith("/zx_firma_estado_v2"))data={fecha:b.p_fecha,estado:"vigente",id:id(77),firmada_en:"2026-12-03T20:00:00Z"};
  else if(u.pathname.endsWith("/zx_cotejo_jornada_pruebas_v1")){
   calls++;assert.equal(req.headers().authorization,"Bearer a.b.c");
   if(fail)return route.fulfill({status:503,headers:cors,body:"{}"});
   const j=b.p_jornada;assert.deepEqual(j,fixture.jornadas.find(x=>x.id===j.id));
   data={version:1,fecha:j.fecha,id_local:j.id,estado:j.fecha==="2026-12-03"?"sin_registro":"coincide",borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false};
  }else{writes++;throw Error("RPC no autorizado en esta prueba");}
  await route.fulfill({status:200,headers:cors,body:JSON.stringify(data)});
 });
 await context.route("**/api/fichaje/**",async route=>{writes++;await route.abort();});
 const page=context.pages()[0]||await context.newPage();await page.goto(url);return page;
}
const resumen="3 de 4 jornadas coinciden con el servidor";
async function esperar(page,txt){await page.waitForFunction(t=>document.querySelector("#estadoCotejo").textContent.includes(t),txt,{timeout:15000});}
async function entrar(page){await page.locator("#correo").fill("fixture@example.invalid");await page.locator("#clave").fill("fixture");await page.locator("#entrar").click();await page.locator("#jornada").waitFor({state:"visible"});await page.locator("#revisionCopias summary").click();}
try{
 let p=await launch();await entrar(p);await esperar(p,"No hay copias");
 await p.locator("#copia").setInputFiles({name:"fixture.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(fixture))});
 await p.locator("#conservarCotejo").click();await esperar(p,resumen);assert.equal(calls,4);console.log("OK 1 conservación local y cotejo");
 await p.locator("#salir").click();assert.equal(await p.locator("#estadoCotejo").textContent(),"");await entrar(p);await esperar(p,resumen);assert.equal(calls,8);console.log("OK 2 cierre y nueva sesión sin JSON");
 await context.close();context=null;p=await launch();await entrar(p);await esperar(p,resumen);assert.equal(calls,12);console.log("OK 3 cierre completo de WebKit y reapertura de perfil");
 await context.setOffline(true);await esperar(p,"Sin conexión");assert.equal(await p.evaluate(()=>navigator.onLine),false);assert.equal(calls,12);await context.setOffline(false);await esperar(p,resumen);assert.equal(calls,16);console.log("OK 4 pérdida y recuperación de conexión");
 fail=true;await context.setOffline(true);await esperar(p,"Sin conexión");await context.setOffline(false);await esperar(p,"Cotejo pendiente");await p.waitForFunction(()=>document.querySelector("#estadoCotejo").textContent.includes("0 de 4"));assert.equal(calls,20);
 fail=false;await context.setOffline(true);await esperar(p,"Sin conexión");await context.setOffline(false);await esperar(p,resumen);assert.equal(calls,24);console.log("OK 5 caída del servidor y recuperación");
 await p.locator("#salir").click();owner=id(98);await entrar(p);await esperar(p,"No hay copias");assert.equal(calls,24);console.log("OK 6 separación de cuentas");
 assert.equal(writes,0);console.log("OK 7 ninguna escritura remota");
}finally{if(context)await context.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
