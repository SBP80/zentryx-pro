import test from "node:test";
import assert from "node:assert/strict";
import {crearCacheConsultas,ZX_VERSION} from "../../src/core/cache_consultas.mjs";
const inicio=1795880000000;
const op={select:"id,nombre",eq:[["empresa_id","e1"]],order:[["nombre",{ascending:true}]],limit:20};
const fila={id:"ficticio",nombre:"Prueba"};
const resultado=data=>({data,error:null});
function entorno(){
 const mapa=new Map([["zentryx_backend_queue","cola anterior"],["zentryx_offline_queue","otra cola"],["zentryx_cache_clientes","copia anterior"]]);
 const estado={usuario_id:"u1",empresa_id:"e1",session_id:"s1",revision_permisos:"r1",valida:true,ahora:inicio,fallo:null};
 const storage={getItem(k){if(estado.fallo==="leer")throw Error("bloqueado");return mapa.get(k)??null;},setItem(k,v){if(estado.fallo==="cuota")throw Error("cuota");if(estado.fallo!=="ignorar")mapa.set(k,v);},removeItem(k){mapa.delete(k);}};
 const config={storage,obtenerIdentidad:()=>estado.valida?{...estado}:null,tablasPermitidas:{clientes:["id,nombre","id"]},ahora:()=>estado.ahora,ttlMs:1000};
 return {mapa,estado,config,c:crearCacheConsultas(config)};
}
test("caché exacta V1002 guarda y recupera solo el resultado de la misma consulta",()=>{
 const e=entorno();assert.equal(ZX_VERSION,"1002");const t=e.c.iniciar("clientes",op);
 assert.equal(e.c.leer(t).estado,"ausente");assert.equal(e.c.guardar(t,resultado([fila])).guardado,true);
 const c2=crearCacheConsultas(e.config),r=c2.leer(c2.iniciar("clientes",op));assert.equal(r.estado,"disponible");assert.deepEqual(r.data,[fila]);
});
test("distintos filtros, límite, orden o proyección no reutilizan una consulta anterior",()=>{
 const e=entorno();e.c.guardar(e.c.iniciar("clientes",op),resultado([fila]));
 for(const cambio of [{eq:[["empresa_id","e2"]]},{limit:21},{order:[["nombre",{ascending:false}]]},{select:"id"},{neq:[["id","x"]]}]){
  assert.equal(e.c.leer(e.c.iniciar("clientes",{...op,...cambio})).estado,"ausente");
 }
});
test("empresa, trabajador y revisión de permisos son ámbitos diferentes",()=>{
 for(const cambio of [{usuario_id:"u2"},{empresa_id:"e2"},{revision_permisos:"r2"}]){
  const e=entorno(),t=e.c.iniciar("clientes",op);e.c.guardar(t,resultado([fila]));Object.assign(e.estado,cambio);
  assert.throws(()=>e.c.leer(t),{codigo:"ZX_CACHE_IDENTIDAD"});
  assert.equal(e.c.leer(e.c.iniciar("clientes",op)).estado,"ausente");
 }
});
test("un nuevo login del mismo trabajador puede recuperar su copia, no usar el ticket antiguo",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);e.c.guardar(t,resultado([fila]));e.estado.session_id="s2";
 assert.throws(()=>e.c.leer(t),{codigo:"ZX_CACHE_IDENTIDAD"});
 assert.equal(e.c.leer(e.c.iniciar("clientes",op)).estado,"disponible");
});
test("respuesta tardía tras cambio de sesión no se guarda ni se muestra",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);e.estado.session_id="s2";
 assert.throws(()=>e.c.guardar(t,resultado([fila])),{codigo:"ZX_CACHE_IDENTIDAD"});
 assert.equal(e.c.leer(e.c.iniciar("clientes",op)).estado,"ausente");
});
test("sin identidad válida no se leen ni se guardan resultados",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);e.estado.valida=false;
 for(const fn of [()=>e.c.iniciar("clientes",op),()=>e.c.leer(t),()=>e.c.guardar(t,resultado([fila]))])assert.throws(fn,{codigo:"ZX_CACHE_IDENTIDAD"});
});
test("consultas arbitrarias y proyecciones no autorizadas se rechazan",()=>{
 const e=entorno();
 for(const cambio of [{query:()=>{}},{select:"*"},{select:"id,pin_hash"},{select:"id,otro"},{order:[["nombre",{foreignTable:"otra"}]]},{limit:0},{eq:[["id",{}]]}])
  assert.throws(()=>e.c.iniciar("clientes",{...op,...cambio}),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
 assert.throws(()=>e.c.iniciar("usuarios",{select:"id"}),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
});
test("no guarda filas con campos adicionales, secretos o estructuras no autorizadas",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);
 for(const dato of [{...fila,pin_hash:"ficticio"},{...fila,nombre:{privado:"x"}}])assert.throws(()=>e.c.guardar(t,resultado([dato])),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
 assert.equal(e.c.leer(t).estado,"ausente");
});
test("un error remoto o una respuesta ya procedente de caché no crea copia nueva",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);
 for(const r of [{data:[fila],error:{code:"42501"}},{data:[fila],error:null,offline:true},{data:[fila],error:null,source:"cache"}])assert.throws(()=>e.c.guardar(t,r),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
 assert.equal(e.c.leer(t).estado,"ausente");
});
test("resultado vacío confirmado se distingue de consulta no guardada",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);e.c.guardar(t,resultado([]));const r=e.c.leer(t);assert.equal(r.estado,"disponible");assert.deepEqual(r.data,[]);
});
test("caducidad y reloj incoherente no entregan datos",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);e.c.guardar(t,resultado([fila]));e.estado.ahora=inicio-1;assert.equal(e.c.leer(t).estado,"no_verificable");e.estado.ahora=inicio+1000;assert.equal(e.c.leer(t).estado,"caducada");
});
test("fallos de almacenamiento y copia dañada no se presentan como datos disponibles",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);
 for(const fallo of ["cuota","ignorar"]){e.estado.fallo=fallo;assert.throws(()=>e.c.guardar(t,resultado([fila])),{codigo:"ZX_CACHE_STORAGE"});}
 e.estado.fallo=null;e.c.guardar(t,resultado([fila]));const key=[...e.mapa.keys()].find(k=>k.startsWith("zx_cache_consultas_v1002:"));e.mapa.set(key,"{mal");
 assert.equal(e.c.leer(t).estado,"no_verificable");e.estado.fallo="leer";assert.equal(e.c.leer(t).estado,"no_verificable");
});
test("eliminar solo borra el resultado actual y conserva las colas y cachés anteriores",()=>{
 const e=entorno(),a=e.c.iniciar("clientes",op);e.c.guardar(a,resultado([fila]));e.estado.usuario_id="u2";const b=e.c.iniciar("clientes",op);e.c.guardar(b,resultado([fila]));
 assert.throws(()=>e.c.eliminar(a),{codigo:"ZX_CACHE_IDENTIDAD"});assert.equal(e.c.eliminar(b),true);
 assert.equal(e.mapa.get("zentryx_backend_queue"),"cola anterior");assert.equal(e.mapa.get("zentryx_offline_queue"),"otra cola");assert.equal(e.mapa.get("zentryx_cache_clientes"),"copia anterior");
 e.estado.usuario_id="u1";assert.equal(e.c.leer(e.c.iniciar("clientes",op)).estado,"disponible");
});
test("ticket fabricado y resultado con metadatos de otro ámbito no se aceptan",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);assert.throws(()=>e.c.leer({}),{codigo:"ZX_CACHE_IDENTIDAD"});e.c.guardar(t,resultado([fila]));
 const key=[...e.mapa.keys()].find(k=>k.startsWith("zx_cache_consultas_v1002:")),v=JSON.parse(e.mapa.get(key));v.alcance[1]="otro";e.mapa.set(key,JSON.stringify(v));assert.equal(e.c.leer(t).estado,"no_verificable");
});

test("los campos de filtro u orden no admiten valores convertidos implícitamente",()=>{
 const e=entorno();for(const cambio of [{eq:[[undefined,"x"]]},{eq:[[null,"x"]]},{order:[[undefined,{}]]},{order:[[null,{}]]}])
  assert.throws(()=>e.c.iniciar("clientes",{...op,...cambio}),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
});
test("la proyección debe contener todas las columnas declaradas, incluso si su valor es nulo",()=>{
 const e=entorno(),t=e.c.iniciar("clientes",op);
 assert.throws(()=>e.c.guardar(t,resultado([{id:"ficticio"}])),{codigo:"ZX_CACHE_CONSULTA_NO_COMPATIBLE"});
 assert.equal(e.c.leer(t).estado,"ausente");
 e.c.guardar(t,resultado([{id:"ficticio",nombre:null}]));assert.equal(e.c.leer(t).data[0].nombre,null);
});
