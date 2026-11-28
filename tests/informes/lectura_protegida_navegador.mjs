// V1001 - Prueba del ciclo de vida en navegador real, con datos ficticios.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright";
const raiz=new URL("../../",import.meta.url),rutas=new Set(["/src/core/cache_consultas.mjs","/src/core/lectura_cacheada.mjs","/src/core/lectura_protegida.mjs"]);
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,"http://127.0.0.1").pathname;
 const headers={"Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; connect-src 'self'; object-src 'none'"};
 if(p==="/"||p==="/otra"){res.writeHead(200,{...headers,"Content-Type":"text/html; charset=utf-8"});res.end("<!doctype html><meta charset=utf-8><title>Prueba ficticia</title>");return;}
 if(req.method!=="GET"||!rutas.has(p)){res.writeHead(404);res.end();return;}
 try{const b=await readFile(new URL(p.slice(1),raiz));res.writeHead(200,{...headers,"Content-Type":"text/javascript; charset=utf-8"});res.end(b);}catch(_){res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,motor=process.env.ZX_NAVEGADOR||"chromium";
assert.ok(["chromium","webkit"].includes(motor));
const navegador=await ({chromium,webkit}[motor]).launch();
try{
 const ctx=await navegador.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await ctx.route(u=>u.origin!==origin,r=>r.abort());
 const p=await ctx.newPage();await p.goto(origin);
 const preparar=async(p)=>p.evaluate(async()=>{
  const {crearLecturaProtegida}=await import("/src/core/lectura_protegida.mjs");
  const a={verificada:true,usuario_id:"u-a",empresa_id:"e-a",session_id:"s-a",revision_permisos:"r1",valida_hasta:300000,offline_permitido:true};
  const e={a,red:true,r:{estado:"ok",data:[{id:"ficticio",nombre:"Prueba A"}]},t:100000,llamadas:0};
  e.c=crearLecturaProtegida({tabla:"clientes",consulta:{select:"id,nombre",limit:1},tablasPermitidas:{clientes:["id,nombre"]},obtenerAutorizacion:()=>({...a}),consultarRemoto:async()=>{e.llamadas++;return e.r;},hayConexion:()=>e.red,ahora:()=>e.t,ttlMs:1000});
  window.addEventListener("pagehide",e.c.cerrar,{once:true});window.__prueba=e;
 });
 const leer=p=>p.evaluate(async()=>{const r=await window.__prueba.c.leer();return {estado:r.estado,data:r.data,source:r.source};});
 await preparar(p);
 await p.evaluate(()=>{localStorage.setItem("zentryx_backend_queue","cola anterior");localStorage.setItem("zentryx_cache_clientes","copia anterior");});
 assert.equal((await leer(p)).source,"backend");await p.evaluate(()=>{window.__prueba.red=false;});assert.equal((await leer(p)).source,"cache");
 const b=await ctx.newPage();await b.goto(origin);await preparar(b);await b.evaluate(()=>{window.__prueba.red=false;});assert.equal((await leer(b)).estado,"sin_copia");
 // Disparar el evento de ciclo de vida para comprobar la respuesta, sin asumir BFCache activo.
 await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));assert.equal((await leer(p)).estado,"sin_autorizacion");
 await p.reload();await preparar(p);await p.evaluate(()=>{window.__prueba.red=false;});assert.equal((await leer(p)).estado,"sin_copia");
 assert.deepEqual(await p.evaluate(()=>Object.keys(localStorage).sort()),["zentryx_backend_queue","zentryx_cache_clientes"]);
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem("zentryx_backend_queue"),localStorage.getItem("zentryx_cache_clientes")]),["cola anterior","copia anterior"]);
 await ctx.close();console.log("OK: lectura protegida V1002, dos pestañas, cierre pagehide simulado y recarga real sin recuperar información confidencial.");
}finally{await navegador.close();await new Promise(r=>server.close(r));}
