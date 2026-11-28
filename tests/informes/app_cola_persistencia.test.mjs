import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/app.js",import.meta.url),"utf8");
const Q="zentryx_offline_queue",C="zentryx_cache_clientes";
const original=[{id:"ficticio",nombre:"Anterior"}],pendiente={id:"pendiente-previo",estado:"pendiente",tabla:"clientes",operacion:"insert",data:[{id:"otro"}]};
function entorno({online=false,remoto=null,almacen=new Map([[Q,JSON.stringify([pendiente])],[C,JSON.stringify(original)]])}={}){
 const estado={fallo:null},escrituras=[];
 const localStorage={getItem(k){if(k===Q&&estado.fallo==="leer")throw Error("Storage blocked");return almacen.has(k)?almacen.get(k):null;},setItem(k,v){escrituras.push(k);if(k===Q&&estado.fallo==="cuota")throw Error("QuotaExceededError");if(k===Q&&estado.fallo==="ignorar")return;almacen.set(k,v);},removeItem(k){almacen.delete(k);}};
 const window={sb:remoto},document={readyState:"loading",body:null,addEventListener(){}};
 runInNewContext(src,{window,document,localStorage,navigator:{onLine:online},console:{log(){},warn(){}},setTimeout(){return 1},clearTimeout(){},Date,Math});
 return {app:window.ZENTRYX,estado,almacen,escrituras};
}
const operaciones=[
 ["insert",a=>a.insert("clientes",{id:"nuevo",nombre:"Nuevo"})],
 ["update",a=>a.update("clientes",{nombre:"Cambio"},"id","ficticio")],
 ["upsert",a=>a.upsert("clientes",{id:"ficticio",nombre:"Cambio"})],
 ["delete",a=>a.remove("clientes","id","ficticio")]
];
const redFallida=()=>({__zx_wrapped_client:true,from(){const fallo=()=>Promise.reject(Error("network failed"));return {insert:fallo,upsert:fallo,update(){return {eq:fallo}},delete(){return {eq:fallo}}}}});
test("Cola antigua: las cuatro escrituras offline confirman cola antes de cambiar caché",async()=>{
 for(const [tipo,fn] of operaciones){
  const e=entorno();const r=await fn(e.app);assert.equal(r.error,null,tipo);assert.equal(r.offline,true,tipo);
  const q=JSON.parse(e.almacen.get(Q));assert.equal(q.length,2,tipo);assert.deepEqual(q[0],pendiente);assert.equal(q[1].operacion,tipo);
  assert.equal(e.escrituras[0],Q);assert.equal(e.escrituras[1],C);assert.notDeepEqual(JSON.parse(e.almacen.get(C)),original);
  assert.equal(entorno({almacen:e.almacen}).app.colaPendiente().length,2);
 }
});
test("Cola antigua: cuota agotada o escritura ignorada nunca confirma ninguna de las cuatro operaciones",async()=>{
 for(const fallo of ["cuota","ignorar"])for(const [tipo,fn] of operaciones){
  const e=entorno();e.estado.fallo=fallo;const antes=e.almacen.get(Q);const r=await fn(e.app);
  assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE",tipo+" "+fallo);assert.equal(r.queued,false);assert.equal(r.data,null);
  assert.equal(e.almacen.get(Q),antes);assert.equal(e.almacen.get(C),JSON.stringify(original));assert.ok(!e.escrituras.includes(C));
 }
});
test("Cola antigua: datos ilegibles o lectura bloqueada no se reemplazan por una cola vacía",async()=>{
 for(const contenido of ["{mal","{}","null",""]){
  const e=entorno();e.almacen.set(Q,contenido);const r=await operaciones[0][1](e.app);
  assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.almacen.get(Q),contenido);assert.equal(e.almacen.get(C),JSON.stringify(original));assert.equal(e.escrituras.length,0);
 }
 const e=entorno();e.estado.fallo="leer";assert.equal((await operaciones[0][1](e.app)).error?.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.escrituras.length,0);
});
test("Cola antigua: fallo de red y fallo local no confirman guardado ni cambian caché",async()=>{
 for(const [tipo,fn] of operaciones){const e=entorno({online:true,remoto:redFallida()});e.estado.fallo="cuota";const r=await fn(e.app);assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE",tipo);assert.equal(e.almacen.get(Q),JSON.stringify([pendiente]));assert.equal(e.almacen.get(C),JSON.stringify(original));}
});
test("Cola antigua: fallo de red con almacenamiento correcto conserva las cuatro operaciones",async()=>{
 for(const [tipo,fn] of operaciones){const e=entorno({online:true,remoto:redFallida()});const r=await fn(e.app);assert.equal(r.error,null,tipo);assert.equal(r.degradada,true);assert.equal(JSON.parse(e.almacen.get(Q))[1].operacion,tipo);assert.equal(e.escrituras[0],Q);assert.equal(e.escrituras[1],C);}
});
test("Cola antigua: servicios directos tampoco ocultan un fallo de persistencia",()=>{
 const e=entorno();e.estado.fallo="cuota";
 assert.throws(()=>e.app.services.offline.queue({tabla:"clientes",operacion:"insert",data:[{id:"nuevo"}]}),{codigo:"ZX_QUEUE_STORAGE"});
 assert.throws(()=>e.app.guardarOffline("clientes","insert",{id:"nuevo"}),{codigo:"ZX_QUEUE_STORAGE"});
 assert.equal(e.almacen.get(Q),JSON.stringify([pendiente]));
});
test("Cola antigua: una operación idéntica confirmada no se vuelve a guardar ni duplicar",async()=>{
 const e=entorno();await operaciones[0][1](e.app);e.estado.fallo="cuota";
 const r=await operaciones[0][1](e.app);assert.equal(r.error,null);assert.equal(JSON.parse(e.almacen.get(Q)).length,2);
});
