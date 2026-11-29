// Horas extra V3090: mismo módulo que la app, navegador y base simulados.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/modules/horas_extra.js",import.meta.url),"utf8");
const hooks="window.prueba={identidadHoras,leerCacheHoras,guardarCacheHoras,cacheActualHoras,datosOfflineHoras,cargarHoras,registroPorId};";
const codigo=src.replace(/\}\)\(\);\s*$/,hooks+"})();");
function entorno(){
 const mapa=new Map(),e={sesion:{id:"a",empresa_id:"e",session_id:"s1",rol:"Operario",usuario:"a"},valida:true,permiso:true,offline:true,consultas:[],respuesta:null};
 const localStorage={getItem:k=>k==="zentryx_session"?JSON.stringify(e.sesion):mapa.get(k)||null,setItem:(k,v)=>mapa.set(k,v)};
 const window={ZENTRYX_sessionValid:()=>e.valida,ZENTRYX_readSession:()=>e.sesion,ZENTRYX:{puede:()=>e.permiso}};
 const sb={from(tabla){e.consultas.push(tabla);let q={select(){return q},gt(){return q},eq(){return q},order(){return q},then(resolve,reject){return Promise.resolve(tabla==="jornadas"?{data:[]}:e.respuesta?.()).then(resolve,reject)}};return q;}};
 window.sb=sb;
 const document={getElementById:()=>null,body:{style:{}}};
 const navigator={get onLine(){return !e.offline}};
 runInNewContext(codigo,{window,document,navigator,localStorage,console});
 return {e,mapa,h:window.prueba};
}
const fila=(usuario_id,id=usuario_id)=>({id,usuario_id,minutos:60,importe:20});
test("no lee la copia antigua sin propietario",()=>{const {mapa,h}=entorno();mapa.set("zentryx_cache_horas_extra_pro",JSON.stringify([fila("otro")]));assert.deepEqual(Array.from(h.datosOfflineHoras()),[]);});
test("operario solo conserva sus registros y no reutiliza los de otro usuario",()=>{const {e,h}=entorno();assert.equal(h.guardarCacheHoras([fila("a"),fila("b")]),true);assert.equal(h.datosOfflineHoras().length,1);e.sesion={...e.sesion,id:"b",session_id:"s2"};assert.equal(h.cacheActualHoras().length,0);assert.equal(h.registroPorId("a"),null);});
test("empresa y modo de administrador forman parte de la clave",()=>{const {e,h}=entorno();h.guardarCacheHoras([fila("a")]);e.sesion={...e.sesion,empresa_id:"otra"};assert.equal(h.leerCacheHoras().length,0);e.sesion={...e.sesion,empresa_id:"e",rol:"Administrador"};assert.equal(h.leerCacheHoras().length,0);h.guardarCacheHoras([fila("a"),fila("b")]);assert.equal(h.datosOfflineHoras().length,2);e.sesion={...e.sesion,rol:"Operario"};assert.equal(h.cacheActualHoras().length,1);});
test("sin sesión válida o permiso no lee ni guarda",()=>{const {e,h}=entorno();h.guardarCacheHoras([fila("a")]);h.datosOfflineHoras();e.permiso=false;assert.equal(h.cacheActualHoras().length,0);assert.equal(h.guardarCacheHoras([fila("b")]),false);e.permiso=true;e.valida=false;assert.equal(h.leerCacheHoras().length,0);});
test("una sesión nueva del mismo propietario puede leer su propia copia, no la memoria anterior",()=>{const {e,h}=entorno();h.guardarCacheHoras([fila("a")]);h.datosOfflineHoras();e.sesion={...e.sesion,session_id:"s2"};assert.equal(h.cacheActualHoras().length,1);});
test("respuesta antigua después de cambiar usuario no se muestra ni se guarda",async()=>{const {e,h}=entorno();e.offline=false;e.respuesta=()=>{e.sesion={...e.sesion,id:"b",session_id:"s2"};return {data:[fila("a")]};};assert.equal((await h.cargarHoras()).length,0);assert.equal(h.leerCacheHoras().length,0);});
test("lectura remota filtra registros ajenos a un operario",async()=>{const {e,h}=entorno();e.offline=false;e.respuesta=()=>({data:[fila("a"),fila("b")]});assert.equal((await h.cargarHoras()).length,1);assert.equal(h.leerCacheHoras().length,1);});
