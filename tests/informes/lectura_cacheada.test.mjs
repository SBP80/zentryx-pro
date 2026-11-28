import test from "node:test";
import assert from "node:assert/strict";
import {crearLecturaCacheada,ZX_VERSION} from "../../src/core/lectura_cacheada.mjs";
const op={select:"id,nombre",eq:[["empresa_id","ficticia"]],limit:1};
const fila={id:"1",nombre:"Prueba"};
const ok=data=>({estado:"ok",data});
function entorno(){
 const mapa=new Map([["zentryx_backend_queue","cola anterior"],["zentryx_cache_clientes","copia anterior"]]);
 const a={verificada:true,usuario_id:"u1",empresa_id:"e1",session_id:"s1",revision_permisos:"r1",valida_hasta:300000,offline_permitido:true};
 const e={a,mapa,t:100000,red:true,r:ok([fila]),llamadas:0,fallo:null};
 const storage={getItem:k=>mapa.get(k)??null,setItem(k,v){if(e.fallo==="cuota")throw Error("cuota");mapa.set(k,v);},removeItem(k){if(e.fallo==="borrar")throw Error("bloqueado");mapa.delete(k);}};
 e.config={tabla:"clientes",consulta:op,storage,tablasPermitidas:{clientes:["id,nombre"]},obtenerAutorizacion:()=>({...a}),consultarRemoto:async p=>{e.llamadas++;e.peticion=p;if(e.r instanceof Error)throw e.r;return e.r;},hayConexion:()=>e.red,ahora:()=>e.t,ttlMs:1000};
 e.crear=()=>crearLecturaCacheada(e.config);e.c=e.crear();return e;
}
test("lectura V1002: resultado vacío confirmado sustituye la copia de la misma consulta",async()=>{
 const e=entorno();assert.equal(ZX_VERSION,"1002");assert.deepEqual((await e.c.leer()).data,[fila]);
 e.r=ok([]);const r=await e.c.leer();assert.equal(r.source,"backend");assert.deepEqual(r.data,[]);assert.equal(r.cache_guardada,true);
 e.red=false;const c=await e.c.leer();assert.equal(c.source,"cache");assert.deepEqual(c.data,[]);assert.equal(e.llamadas,2);
});
test("fallo de red explícito recupera solo copia de consulta exacta; error remoto no",async()=>{
 const e=entorno();await e.c.leer();e.r={estado:"sin_red"};assert.deepEqual((await e.c.leer()).data,[fila]);
 e.r={estado:"error"};assert.equal((await e.c.leer()).source,"none");e.r=Error("network failed");assert.equal((await e.c.leer()).source,"none");
 e.config.consulta={...op,limit:2};e.red=false;assert.equal((await e.crear().leer()).estado,"sin_copia");
});
test("sin autorización verificada o caducada nunca consulta ni lee caché",async()=>{
 const e=entorno();await e.c.leer();e.a.verificada=false;assert.equal((await e.c.leer()).estado,"sin_autorizacion");
 e.a.verificada=true;e.t=e.a.valida_hasta;assert.equal((await e.c.leer()).estado,"sin_autorizacion");assert.equal(e.llamadas,1);
});
test("sin permiso offline ni con copia previa se entregan datos",async()=>{
 const e=entorno();await e.c.leer();e.a.offline_permitido=false;e.red=false;assert.equal((await e.c.leer()).error.codigo,"ZX_LECTURA_OFFLINE_NO_AUTORIZADA");
});
test("otra empresa, trabajador, sesión o revisión no acceden a una copia anterior",async()=>{
 for(const cambio of [{empresa_id:"e2"},{usuario_id:"u2"},{session_id:"s2"},{revision_permisos:"r2"}]){
  const e=entorno();await e.c.leer();Object.assign(e.a,cambio);e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");
 }
});
test("denegación remota elimina la copia y bloquea esa autorización",async()=>{
 const e=entorno();await e.c.leer();e.r={estado:"denegado"};assert.equal((await e.c.leer()).estado,"denegado");
 e.red=false;assert.equal((await e.c.leer()).estado,"sin_autorizacion");assert.equal((await e.crear().leer()).estado,"sin_copia");
 assert.equal(e.mapa.get("zentryx_backend_queue"),"cola anterior");assert.equal(e.mapa.get("zentryx_cache_clientes"),"copia anterior");
});
test("si falla borrar una copia denegada, la instancia no vuelve a entregarla",async()=>{
 const e=entorno();await e.c.leer();e.fallo="borrar";e.r={estado:"denegado"};assert.equal((await e.c.leer()).estado,"denegado");
 e.red=false;assert.equal((await e.c.leer()).estado,"sin_autorizacion");
});
test("respuesta tardía tras cambio de autorización no guarda ni entrega datos",async()=>{
 const e=entorno();let resolver;e.config.consultarRemoto=()=>new Promise(r=>resolver=r);const c=e.crear(),p=c.leer();await Promise.resolve();
 e.a.session_id="s2";resolver(ok([fila]));assert.equal((await p).estado,"sin_autorizacion");
 e.red=false;assert.equal((await c.leer()).estado,"sin_copia");
});
test("dos lecturas simultáneas de la misma autorización comparten la petición",async()=>{
 const e=entorno();let resolver;e.config.consultarRemoto=()=>{e.llamadas++;return new Promise(r=>resolver=r);};const c=e.crear(),p=c.leer(),q=c.leer();
 assert.equal(p,q);await Promise.resolve();assert.equal(e.llamadas,1);resolver(ok([fila]));assert.deepEqual((await p).data,[fila]);
});
test("consulta no declarativa y respuesta con campos no autorizados se rechazan",async()=>{
 const e=entorno();e.config.consulta={...op,query:()=>{}};assert.throws(()=>e.crear(),{codigo:"ZX_LECTURA_CONFIG"});
 e.r=ok([{...fila,pin_hash:"ficticio"}]);assert.equal((await e.c.leer()).error.codigo,"ZX_LECTURA_RESPUESTA");
});
test("cuota agotada permite mostrar la respuesta remota sin afirmar que hay copia",async()=>{
 const e=entorno();e.fallo="cuota";const r=await e.c.leer();assert.equal(r.source,"backend");assert.equal(r.cache_guardada,false);
 e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");
});
test("caducidad de copia es independiente de la autorización vigente",async()=>{
 const e=entorno();await e.c.leer();e.t+=1000;e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");
});

test("autorización retirada antes de ejecutar la tarea no inicia la petición remota",async()=>{
 const e=entorno(),p=e.c.leer();e.a.verificada=false;assert.equal((await p).estado,"sin_autorizacion");assert.equal(e.llamadas,0);
});
test("sin permiso offline se permite la lectura remota válida pero no se almacena",async()=>{
 const e=entorno();e.a.offline_permitido=false;const r=await e.c.leer();assert.equal(r.source,"backend");assert.equal(r.cache_guardada,false);
 assert.equal([...e.mapa.keys()].filter(k=>k.startsWith("zx_cache_consultas")).length,0);
 e.a.offline_permitido=true;e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");
});
test("fallo al guardar resultado vacío no permite recuperar la copia anterior",async()=>{
 const e=entorno();await e.c.leer();e.fallo="cuota";e.r=ok([]);const r=await e.c.leer();assert.equal(r.cache_guardada,false);assert.deepEqual(r.data,[]);
 e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");assert.equal((await e.crear().leer()).estado,"sin_copia");
});
test("cuando no se puede escribir ni borrar no se entrega copia obsoleta en esta instancia",async()=>{
 const e=entorno();await e.c.leer();e.config.storage.setItem=()=>{throw Error("bloqueado");};e.config.storage.removeItem=()=>{throw Error("bloqueado");};
 e.r=ok([]);assert.equal((await e.c.leer()).cache_guardada,false);e.red=false;assert.equal((await e.c.leer()).estado,"sin_copia");
});
test("una respuesta mayor al límite o con error adjunto no se acepta",async()=>{
 const e=entorno();e.r=ok([fila,{...fila,id:"2"}]);assert.equal((await e.c.leer()).error.codigo,"ZX_LECTURA_RESPUESTA");
 e.r={estado:"ok",data:[fila],error:{code:"42501"}};assert.equal((await e.c.leer()).source,"none");
});
