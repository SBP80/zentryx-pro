// V1001 - Auditoría de caché y cambio de identidad. Sin código de producción ni red real.
// Los casos TODO son defectos reproducibles; no cuentan como pruebas superadas.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const backend=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8");
const app=readFileSync(new URL("../../src/app.js",import.meta.url),"utf8");
const Q="zentryx_backend_queue",QA="zentryx_offline_queue",C="zentryx_backend_cache_clientes",CA="zentryx_cache_clientes";
const filas=[{id:"1",empresa_id:"e1",nombre:"Uno",orden:1},{id:"2",empresa_id:"e2",nombre:"Dos",orden:2}];
function entorno({legacy=false,online=false,remoto=null}={}){
 const estado={id:"u1",empresa_id:"e1",usuario:"usuario-a",session_id:"s1",valida:true};
 const store=new Map([[C,JSON.stringify(filas)],[CA,JSON.stringify(filas)]]);
 const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 const window={ZENTRYX_sessionValid:()=>estado.valida,ZENTRYX_readSession:()=>({...estado}),ZENTRYX:{usuarioActual:()=>({...estado})},sb:remoto,addEventListener(){},dispatchEvent(){}};
 const document={readyState:"loading",body:null,addEventListener(){}};
 runInNewContext(legacy?app:backend,{window,document,localStorage,navigator:{onLine:online},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){},Date,Math});
 return {b:window.ZENTRYX_BACKEND,a:window.ZENTRYX,estado,store,cambiar(){Object.assign(estado,{id:"u2",empresa_id:"e2",usuario:"usuario-b",session_id:"s2"});}};
}
function diferido(tipo){
 const peticiones=[],respuestas=[];
 return {__zx_wrapped_client:true,peticiones,respuestas,from(tabla){return {[tipo](data){peticiones.push({tabla,data});return new Promise((ok,no)=>respuestas.push({ok,no}));}}}};
}
const ids=r=>Array.from(r.data||[],x=>x.id);
test("control: el gestor lee las dos filas ficticias cuando no se pide filtro",async()=>{
 const e=entorno();const r=await e.b.get("clientes");assert.equal(r.offline,true);assert.deepEqual(ids(r),["1","2"]);
});
test("control: el gestor antiguo conserva una operación sin red",async()=>{
 const e=entorno({legacy:true});const r=await e.a.insert("clientes",{id:"ficticio"});assert.equal(r.error,null);
 assert.equal(JSON.parse(e.store.get(QA)).length,1);
});
test("pendiente: filtro explícito de empresa offline",{todo:"Backend V3131 devuelve la caché completa"},async()=>{
 const e=entorno();const r=await e.b.get("clientes",{eq:[["empresa_id","e1"]]});
 assert.deepEqual(ids(r),["1"]);
});
test("pendiente: límite y orden offline",{todo:"Backend V3131 no aplica orden ni límite"},async()=>{
 const e=entorno();const r=await e.b.get("clientes",{order:[["orden",{ascending:false}]],limit:1});
 assert.deepEqual(ids(r),["2"]);
});
test("pendiente: consulta arbitraria no evaluable no debe devolver filas ajenas",{todo:"Backend V3131 ignora el callback offline"},async()=>{
 const e=entorno();const r=await e.b.get("clientes",{query:q=>q.eq("id","inexistente")});
 assert.equal(ids(r).length,0);
});
test("pendiente: caché escrita por A no puede leerse desde B",{todo:"Backend V3131 usa clave por tabla"},()=>{
 const e=entorno();e.b.cache.set("clientes",[{id:"privado-a"}]);e.cambiar();assert.equal(e.b.cache.get("clientes").length,0);
});
test("pendiente: permiso remoto denegado no debe entregar datos de caché",{todo:"Backend V3131 devuelve caché aun con error de autorización"},async()=>{
 const remoto={from(){return {select(){return Promise.resolve({error:{code:"42501",message:"permission denied"}});}}}};
 const e=entorno({online:true,remoto});const r=await e.b.get("clientes");assert.equal(r.error?.code,"42501");assert.equal(ids(r).length,0);
});
test("pendiente: respuesta de lectura iniciada por A no se entrega a B",{todo:"Backend V3131 no comprueba identidad después de esperar"},async()=>{
 const remoto=diferido("select"),e=entorno({online:true,remoto});
 const p=e.b.get("clientes");assert.equal(remoto.peticiones.length,1);e.cambiar();
 remoto.respuestas[0].ok({data:[{id:"privado-a"}],error:null});const r=await p;
 assert.ok(r.error||!ids(r).includes("privado-a"));assert.ok(!e.b.cache.get("clientes").some(x=>x.id==="privado-a"));
});
test("pendiente: error de red de escritura de A no puede crear una operación atribuida a B",{todo:"Backend V3131 consulta la identidad al guardar tras el error"},async()=>{
 const remoto=diferido("insert"),e=entorno({online:true,remoto});
 const p=e.b.insert("clientes",{id:"operacion-a"});assert.equal(remoto.peticiones.length,1);e.cambiar();
 remoto.respuestas[0].no(Error("network failed"));await p;
 const q=JSON.parse(e.store.get(Q)||"[]");assert.ok(q.every(x=>x.data?.id!=="operacion-a"||x.user_id==="u1"&&x.empresa_id==="e1"));
});
test("pendiente: callback de selección antiguo no devuelve toda la tabla offline",{todo:"App V3123 ignora el callback al usar caché"},async()=>{
 const e=entorno({legacy:true});const r=await e.a.selectCache("clientes",q=>q.select("*").eq("id","inexistente"));
 assert.equal(ids(r).length,0);
});
test("pendiente: cola antigua distingue operaciones iguales de trabajadores diferentes",{todo:"App V3123 deduplica sin identidad"},async()=>{
 const e=entorno({legacy:true});await e.a.insert("clientes",{id:"igual"});e.cambiar();await e.a.insert("clientes",{id:"igual"});
 assert.equal(JSON.parse(e.store.get(QA)).length,2);
});
test("pendiente: cola antigua no envía operaciones ajenas",{todo:"App V3123 no valida propietario antes de enviar"},async()=>{
 let peticiones=0;const remoto={__zx_wrapped_client:true,from(){return {insert(){peticiones++;return Promise.resolve({error:null});}}}};
 const e=entorno({legacy:true,online:true,remoto});
 e.store.set(QA,JSON.stringify([{id:"pendiente-a",estado:"pendiente",usuario:"usuario-a",usuario_id:"u1",empresa_id:"e1",tabla:"clientes",operacion:"insert",data:[{id:"registro-a"}]}]));
 e.cambiar();await e.a.syncOfflineQueue();assert.equal(peticiones,0);assert.equal(JSON.parse(e.store.get(QA))[0].estado,"pendiente");
});
