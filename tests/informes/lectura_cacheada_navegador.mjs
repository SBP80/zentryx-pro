// V1001 - Caché exacta con almacenamiento real y autorización ficticia.
// No usa producción, credenciales ni datos de trabajadores.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const raiz=new URL("../../",import.meta.url),rutas=new Set(["/src/core/cache_consultas.mjs","/src/core/lectura_cacheada.mjs"]);
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,"http://127.0.0.1").pathname;
 const headers={"Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; connect-src 'self'; object-src 'none'"};
 if(p==="/"){res.writeHead(200,{...headers,"Content-Type":"text/html; charset=utf-8"});res.end("<!doctype html><meta charset=utf-8><title>Prueba ficticia</title>");return;}
 if(req.method!=="GET"||!rutas.has(p)){res.writeHead(404);res.end();return;}
 try{const b=await readFile(new URL(p.slice(1),raiz));res.writeHead(200,{...headers,"Content-Type":"text/javascript; charset=utf-8"});res.end(b);}catch(_){res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,motor=process.env.ZX_NAVEGADOR||"chromium";
assert.ok(["chromium","webkit"].includes(motor));
const browser=await ({chromium,webkit}[motor]).launch();
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await ctx.route(u=>u.origin!==origin,r=>r.abort());
 const p=await ctx.newPage();await p.goto(origin);
 const preparar=async(p)=>p.evaluate(async()=>{
  const {crearLecturaCacheada}=await import("/src/core/lectura_cacheada.mjs");
  const a={verificada:true,usuario_id:"u-a",empresa_id:"e-a",session_id:"s-a",revision_permisos:"r1",valida_hasta:300000,offline_permitido:true};
  const e={a,red:true,r:{estado:"ok",data:[{id:"ficticio",nombre:"Prueba A"}]},t:100000,llamadas:0};
  e.c=crearLecturaCacheada({tabla:"clientes",consulta:{select:"id,nombre",limit:1},storage:localStorage,tablasPermitidas:{clientes:["id,nombre"]},obtenerAutorizacion:()=>({...a}),consultarRemoto:async()=>{e.llamadas++;return e.r;},hayConexion:()=>e.red,ahora:()=>e.t,ttlMs:1000});
  window.__prueba=e;
 });
 const leer=p=>p.evaluate(async()=>{const r=await window.__prueba.c.leer();return {estado:r.estado,data:r.data,source:r.source,cache_guardada:r.cache_guardada};});
 await preparar(p);
 await p.evaluate(()=>{localStorage.setItem("zentryx_backend_queue","cola anterior");localStorage.setItem("zentryx_cache_clientes","copia anterior");});
 assert.equal((await leer(p)).source,"backend");
 await p.evaluate(()=>{window.__prueba.red=false;});assert.deepEqual((await leer(p)).data,[{id:"ficticio",nombre:"Prueba A"}]);
 const b=await ctx.newPage();await b.goto(origin);await preparar(b);
 await b.evaluate(()=>{Object.assign(window.__prueba.a,{usuario_id:"u-b",empresa_id:"e-b",session_id:"s-b"});window.__prueba.red=false;});
 assert.equal((await leer(b)).estado,"sin_copia");
 await p.evaluate(()=>{window.__prueba.red=true;window.__prueba.r={estado:"ok",data:[]};});assert.deepEqual((await leer(p)).data,[]);
 await p.evaluate(()=>{window.__prueba.red=false;});const vacia=await leer(p);assert.equal(vacia.source,"cache");assert.deepEqual(vacia.data,[]);
 await p.reload();await preparar(p);
 // Se simula una autorización comprobada de nuevo por el proveedor de prueba.
 await p.evaluate(()=>{window.__prueba.red=false;});assert.deepEqual((await leer(p)).data,[]);
 await p.evaluate(()=>{window.__prueba.red=true;window.__prueba.r={estado:"denegado"};});
 assert.equal((await leer(p)).estado,"denegado");
 await p.evaluate(()=>{window.__prueba.red=false;});assert.equal((await leer(p)).estado,"sin_autorizacion");
 await b.evaluate(()=>{Object.assign(window.__prueba.a,{usuario_id:"u-a",empresa_id:"e-a",session_id:"s-a"});});
 assert.equal((await leer(b)).estado,"sin_copia");
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem("zentryx_backend_queue"),localStorage.getItem("zentryx_cache_clientes")]),["cola anterior","copia anterior"]);
 await ctx.close();
 console.log("OK: lectura V1002 en almacenamiento real, dos trabajadores, resultado vacío, denegación y conservación de las claves antiguas.");
}finally{await browser.close();await new Promise(r=>server.close(r));}
