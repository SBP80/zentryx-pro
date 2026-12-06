// Backend real V3123 en WebKit y localStorage real, cliente remoto ficticio.
// Simula el indicador de conectividad; NO prueba el arranque offline de la PWA.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {webkit} from "playwright";
const backend=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8");
assert.match(backend,/ZX_BACKEND_VERSION="3123"/);
const fixture=`
window.redPrueba=false;
Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>window.redPrueba});
window.operacionesPrueba=[];
window.sb={from(tabla){if(!["vehiculos","usos_vehiculos"].includes(tabla))throw Error("Tabla no autorizada");
 return {update(data){return {eq(campo,valor){window.operacionesPrueba.push({tabla,data,campo,valor});if(window.falloVehiculo && tabla==="vehiculos")return Promise.resolve({error:{message:"network failed antes de aplicar"}});return Promise.resolve({data:[],error:null});}};},
 select(){return {then(resolve){resolve({data:[{id:"v1",km_actual:100},{id:"v2",km_actual:200}],error:null});}};}};
}};
window.ZENTRYX={usuarioActual:()=>({id:"usuario-ficticio",empresa_id:"empresa-ficticia"})};
`;
const server=createServer((req,res)=>{
 if(req.url==="/"){res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"no-store"});return res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js"></script><script src="/backend.js"></script>');}
 if(req.url==="/fixture.js"||req.url==="/backend.js"){res.writeHead(200,{"Content-Type":"application/javascript","Cache-Control":"no-store"});return res.end(req.url==="/fixture.js"?fixture:backend);}
 res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
 browser=await webkit.launch();
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const externos=[];
 await context.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin!==origin){externos.push(url.origin);return route.abort();}return route.continue();});
 let page=await context.newPage();
 await page.goto(origin);
 const a=await page.evaluate(async()=>{
  const b=window.ZENTRYX_BACKEND;
  window.redPrueba=true;
  const inicial=await b.get("vehiculos");
  window.redPrueba=false;
  b.cache.set("usos_vehiculos",[{id:"u1",estado:"en_uso",km_inicio:100}]);
  const cierre=await b.update("usos_vehiculos",{estado:"devuelto",km_fin:150},{field:"id",value:"u1"});
  const vehiculo=await b.update("vehiculos",{km_actual:150,uso_actual_id:null,estado_flota:"libre"},{field:"id",value:"v1"});
  // Un reintento idéntico no debe duplicar la operación pendiente.
  await b.update("vehiculos",{km_actual:150,uso_actual_id:null,estado_flota:"libre"},{field:"id",value:"v1"});
  return {version:b.version,inicial:inicial.source,cierre:cierre.queued,vehiculo:vehiculo.queued,pendientes:b.status().pending,operaciones:window.operacionesPrueba.length};
 });
 assert.deepEqual(a,{version:"3123",inicial:"backend",cierre:true,vehiculo:true,pendientes:2,operaciones:0});
 await page.close();
 page=await context.newPage();await page.goto(origin);
 const b=await page.evaluate(async()=>{
  const api=window.ZENTRYX_BACKEND;
  return {vehiculos:(await api.get("vehiculos")).data,usos:(await api.get("usos_vehiculos")).data,pendientes:api.status().pending,online:api.status().online,operaciones:window.operacionesPrueba.length};
 });
 assert.equal(b.vehiculos.find(x=>x.id==="v1").km_actual,150);
 assert.equal(b.vehiculos.find(x=>x.id==="v2").km_actual,200);
 assert.equal(b.usos[0].estado,"devuelto");
 assert.equal(b.usos[0].km_fin,150);
 assert.equal(b.pendientes,2);assert.equal(b.online,false);assert.equal(b.operaciones,0);
 console.log("OK localStorage real WebKit: cache, cierre, cola y deduplicación conservados tras cerrar y abrir página");
 const c=await page.evaluate(async()=>{
  const api=window.ZENTRYX_BACKEND;window.redPrueba=true;
  const resultado=await api.sync();
  const repeticion=await api.sync();
  window.redPrueba=false;
  return {resultado,repeticion,operaciones:window.operacionesPrueba,pendientes:api.status().pending};
 });
 assert.equal(c.resultado.ok,true);assert.equal(c.resultado.synced,2);
 assert.equal(c.repeticion.synced,0);assert.equal(c.pendientes,0);
 assert.deepEqual(c.operaciones.map(x=>[x.tabla,x.valor]),[["usos_vehiculos","u1"],["vehiculos","v1"]]);
 assert.equal(c.operaciones[0].data.km_fin,150);assert.equal(c.operaciones[1].data.km_actual,150);
 assert.deepEqual(externos,[]);
 console.log("OK sincronización simulada ordenada, sin doble envío tras éxito y sin conexiones externas");
 // Fallo de red antes de aplicar la segunda escritura: no demuestra atomicidad.
 await page.evaluate(async()=>{
  const api=window.ZENTRYX_BACKEND;
  await api.update("usos_vehiculos",{estado:"devuelto",km_fin:210},{field:"id",value:"u2"});
  await api.update("vehiculos",{km_actual:210},{field:"id",value:"v2"});
  window.operacionesPrueba=[];window.falloVehiculo=true;window.redPrueba=true;
 });
 const parcial=await page.evaluate(async()=>{
  const resultado=await window.ZENTRYX_BACKEND.sync();window.redPrueba=false;
  return {resultado,operaciones:window.operacionesPrueba.map(x=>x.tabla)};
 });
 assert.deepEqual(parcial,{resultado:{ok:false,synced:1,pending:1},operaciones:["usos_vehiculos","vehiculos"]});
 await page.close();page=await context.newPage();await page.goto(origin);
 const recuperado=await page.evaluate(async()=>{
  const api=window.ZENTRYX_BACKEND;const antes=api.status().pending;
  window.redPrueba=true;const resultado=await api.sync();window.redPrueba=false;
  return {antes,resultado,operaciones:window.operacionesPrueba.map(x=>[x.tabla,x.valor])};
 });
 assert.deepEqual(recuperado,{antes:1,resultado:{ok:true,synced:1,pending:0},operaciones:[["vehiculos","v2"]]});
 assert.deepEqual(externos,[]);
 console.log("OK fallo parcial antes de aplicar: reintento tras reapertura solo de la escritura pendiente");
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(r=>server.close(r));
}
