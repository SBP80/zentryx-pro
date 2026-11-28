import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const base=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),fix=readFileSync(new URL("../../src/core/backend_queue_fix.js",import.meta.url),"utf8");
const Q="zentryx_backend_queue",vieja="2020-01-01T00:00:00Z";
const item=(id,extra={})=>({id,status:"pending",user_id:"u1",empresa_id:"e1",table:"trabajos",action:"insert",data:{id:"trabajo-1"},created_at:vieja,...extra});
const compuesto=(id,status="pending")=>item(id,{status,action:"fichaje_local_v1",table:"fichajes",data:{evento:{operacion_id:id},original:true},synced_at:vieja});
function entorno(lista,fallo=null,instalar=true){
 const estado={fallo,envios:0,escrituras:0},almacen=new Map([[Q,typeof lista==="string"?lista:JSON.stringify(lista)]]);
 const localStorage={getItem(k){if(k===Q&&estado.fallo==="leer")throw Error("bloqueado");return almacen.has(k)?almacen.get(k):null;},setItem(k,v){if(k===Q){if(estado.fallo==="cuota")throw Error("cuota");estado.escrituras++;if(estado.fallo==="ignorar")return;}almacen.set(k,v);},removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX_sessionValid:()=>true,ZENTRYX_readSession:()=>({id:"u1",empresa_id:"e1",session_id:"s1"}),ZENTRYX:{usuarioActual:()=>({id:"u1",empresa_id:"e1"})},sb:{from(){estado.envios++;return {insert(){return Promise.resolve({error:null});}}}},addEventListener(){},dispatchEvent(){}};
 const ctx={window,localStorage,navigator:{onLine:true},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){},Date,Math,document:{addEventListener(){}}};
 runInNewContext(base,ctx);if(instalar)runInNewContext(fix,ctx);
 return {b:window.ZENTRYX_BACKEND,window,estado,almacen,lista:()=>JSON.parse(almacen.get(Q))};
}
test("reparador no sustituye cola dañada al cargar ni al sincronizar",async()=>{
 for(const raw of ["{mal","{}","null",""]){
  const e=entorno(raw);assert.equal(e.almacen.get(Q),raw);assert.equal(e.estado.escrituras,0);
  assert.equal((await e.b.sync()).storage_error,true);assert.equal(e.estado.envios,0);assert.equal(e.almacen.get(Q),raw);
  assert.throws(()=>e.b.queue.prune(),{codigo:"ZX_QUEUE_STORAGE"});assert.throws(()=>e.b.queue.retryErrors(),{codigo:"ZX_QUEUE_STORAGE"});
 }
});
test("lectura bloqueada no escribe ni envía registros",async()=>{
 const e=entorno([compuesto("a")],"leer");assert.equal(e.estado.escrituras,0);
 assert.equal((await e.b.sync()).storage_error,true);assert.equal(e.estado.envios,0);
 e.estado.fallo=null;assert.equal(e.lista().length,1);
});
test("reparación sin cambios no reescribe almacenamiento",()=>{
 const e=entorno([compuesto("a"),compuesto("b","synced")]);assert.equal(e.estado.escrituras,0);e.window.ZENTRYX.repararCola();assert.equal(e.estado.escrituras,0);
});
test("limpieza no elimina fichajes compuestos antiguos ni cambia los que tienen error",()=>{
 const lista=[compuesto("a"),compuesto("b","synced"),compuesto("c","error")],e=entorno(lista);
 e.b.queue.prune();e.b.queue.retryErrors();assert.deepEqual(e.lista(),lista);
});
test("limpieza mantiene iguales operaciones de distintos usuarios y empresas",()=>{
 const e=entorno([item("a"),item("b",{user_id:"u2"}),item("c",{empresa_id:"e2"}),item("d")]);
 const r=e.b.queue.prune();assert.equal(r.duplicates,1);assert.deepEqual(e.lista().map(x=>x.id),["a","b","c"]);
});
test("una reparación real de materiales conserva los fichajes",()=>{
 const f=compuesto("a"),m=item("b",{table:"trabajos_materiales",data:{material:"pieza",cantidad:2,precio:3}});
 const e=entorno([f,m]);assert.deepEqual(e.lista()[0],f);assert.equal(Object.hasOwn(e.lista()[1].data,"precio"),false);
});
test("fallo de escritura de reparación detiene envío y conserva original",async()=>{
 const lista=[compuesto("a"),item("b",{table:"trabajos_materiales",data:{material:"pieza",precio:3}})];
 for(const fallo of ["cuota","ignorar"]){const e=entorno(lista,fallo);assert.equal((await e.b.sync()).storage_error,true);assert.deepEqual(e.lista(),lista);assert.equal(e.estado.envios,0);}
});
test("limpieza original del backend tampoco borra cola ilegible",()=>{
 const e=entorno("{mal",null,false);assert.throws(()=>e.b.queue.prune(),{codigo:"ZX_QUEUE_STORAGE"});assert.throws(()=>e.b.queue.retryErrors(),{codigo:"ZX_QUEUE_STORAGE"});assert.equal(e.almacen.get(Q),"{mal");
});
test("compactación conserva fichajes compuestos y errores aunque haya mucho historial",()=>{
 const lista=[compuesto("a","synced"),compuesto("b","error"),item("error",{status:"error"}),...Array.from({length:600},(_,k)=>item("hist-"+k,{status:"synced"}))];
 const e=entorno(lista,null,false);e.b.queue.add({table:"trabajos",action:"insert",data:{id:"nuevo"}});
 for(const id of ["a","b","error"])assert.ok(e.lista().some(x=>x.id===id));assert.ok(e.lista().length<lista.length+1);
});
test("limpieza original conserva identidades y fichajes compuestos",()=>{
 const lista=[compuesto("a","synced"),compuesto("b","error"),item("c"),item("d",{empresa_id:"e2"})],e=entorno(lista,null,false);
 e.b.queue.prune();e.b.queue.retryErrors();assert.deepEqual(e.lista(),lista);
});
