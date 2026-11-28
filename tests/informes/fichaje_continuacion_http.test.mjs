import test from "node:test";
import assert from "node:assert/strict";
import {crearApiContinuacionFichaje,RUTA} from "../../server/fichaje/api_continuacion.mjs";
import {crearTransporteContinuacionHttp} from "../../src/core/fichaje_continuacion_http.mjs";
const url="https://fichaje.example.invalid"+RUTA,jwt="a.b.c",id="9007199254740993";
const peticion=(b,extras={})=>new Request(url,{method:"POST",headers:{"authorization":"Bearer "+jwt,"content-type":"application/json",...extras},body:JSON.stringify(b)});
function entorno(){
 const llamadas=[],api=crearApiContinuacionFichaje({leer:async(...a)=>{llamadas.push(["leer",...a]);return {jornada:{id:a[1]}};},insertar:async(...a)=>{llamadas.push(["insertar",...a]);return {ok:true};},cerrar:async(...a)=>{llamadas.push(["cerrar",...a]);return {ok:true};}});
 return {api,llamadas};
}
test("HTTP usa token vigente, ruta fija y no redirige ni usa cookies",async()=>{
 const {api,llamadas}=entorno();let token=jwt;const opciones=[];
 const t=crearTransporteContinuacionHttp({obtenerToken:()=>token,fetchFn:async(r,o)=>{assert.equal(r,RUTA);opciones.push(o);return api(new Request(url,o));}});
 assert.deepEqual(await t.leerContinuacion(id),{jornada:{id}});
 token="d.e.f";
 assert.deepEqual(await t.insertarSiCoincide({identidad:{},jornada_id:id,esperado:{},fichaje:{}}),{ok:true});
 assert.deepEqual(await t.aplicarCierreContinuacion({identidad:{},jornada_id:id,esperado:{},resumen:{},horasExtra:{},agenda:null}),{ok:true});
 assert.deepEqual(llamadas.map(a=>[a[0],a[1]]),[["leer","Bearer a.b.c"],["insertar","Bearer d.e.f"],["cerrar","Bearer d.e.f"]]);
 for(const o of opciones)assert.deepEqual([o.cache,o.credentials,o.redirect,o.mode],["no-store","omit","error","same-origin"]);
});
test("HTTP rechaza credenciales ausentes, orígenes ajenos y métodos no permitidos",async()=>{
 const {api,llamadas}=entorno();const b={accion:"leer",jornada_id:id};
 assert.equal((await api(peticion(b,{authorization:""}))).status,401);
 assert.equal((await api(peticion(b,{origin:"https://ajeno.invalid"}))).status,403);
 assert.equal((await api(new Request(url))).status,405);
 assert.equal((await api(new Request(url+"?token=falso"))).status,404);
 assert.equal((await api(peticion(b,{"content-type":"text/plain"}))).status,415);
 assert.equal(llamadas.length,0);
});
test("HTTP valida identificadores exactos, formato y tamaño antes de llamar a servicios",async()=>{
 const {api,llamadas}=entorno();
 for(const b of [{accion:"leer",jornada_id:9007199254740992},{accion:"leer",jornada_id:"9223372036854775808"},{accion:"leer",jornada_id:id,usuario_id:"otro"},{accion:"insertar",datos:{jornada_id:id}},{accion:"borrar"}])assert.equal((await api(peticion(b))).status,400);
 assert.equal((await api(peticion({accion:"leer",jornada_id:id},{"content-length":"1048577"}))).status,413);
 assert.equal((await api(peticion({accion:"leer",jornada_id:"x".repeat(1048577)}))).status,413);
 assert.equal(llamadas.length,0);
});
test("HTTP no expone errores internos ni credenciales y prohíbe caché",async()=>{
 const api=crearApiContinuacionFichaje({leer:async()=>{throw Error("detalle interno confidencial");},insertar:async()=>{},cerrar:async()=>{}});
 const r=await api(peticion({accion:"leer",jornada_id:id}));
 assert.equal(r.status,500);assert.equal(r.headers.get("cache-control"),"no-store, private");
 assert.deepEqual(await r.json(),{ok:false,codigo:"ZX_SERVICIO_NO_DISPONIBLE"});
});
test("HTTP conserva conflicto y no reintenta una escritura cuya respuesta se pierde",async()=>{
 let n=0;
 const t=crearTransporteContinuacionHttp({obtenerToken:()=>jwt,fetchFn:async()=>{n++;throw Error("conexión perdida");}});
 await assert.rejects(t.aplicarCierreContinuacion({}),{codigo:"ZX_RED_NO_DISPONIBLE"});assert.equal(n,1);
 const api=crearApiContinuacionFichaje({leer:async()=>{throw Object.assign(Error("privado"),{codigo:"ZX_ACCESO_DENEGADO"});},insertar:async()=>{},cerrar:async()=>{}});
 const otro=crearTransporteContinuacionHttp({obtenerToken:()=>jwt,fetchFn:async(r,o)=>api(new Request(url,o))});
 await assert.rejects(otro.leerContinuacion(id),{codigo:"ZX_ACCESO_DENEGADO"});
});
test("HTTP detiene una sesión sin token y una respuesta mal formada",async()=>{
 const t=crearTransporteContinuacionHttp({obtenerToken:()=>null,fetchFn:async()=>{throw Error("No debe llamar");}});
 await assert.rejects(t.leerContinuacion(id),{codigo:"ZX_SESION_INVALIDA"});
 const malo=crearTransporteContinuacionHttp({obtenerToken:()=>jwt,fetchFn:async()=>new Response("no JSON")});
 await assert.rejects(malo.leerContinuacion(id),{codigo:"ZX_RESPUESTA_INVALIDA"});
});

test("HTTP de preview permite solo cookies del mismo origen, pero exige token de Fichaje",async()=>{
 const {api,llamadas}=entorno();let token=jwt;let opciones;
 const t=crearTransporteContinuacionHttp({obtenerToken:()=>token,previewProtegida:true,fetchFn:async(r,o)=>{opciones=o;assert.equal(r,RUTA);return api(new Request(url,o));}});
 assert.deepEqual(await t.leerContinuacion(id),{jornada:{id}});
 assert.equal(opciones.credentials,"same-origin");assert.equal(opciones.mode,"same-origin");assert.equal(opciones.redirect,"error");assert.equal(opciones.headers.Authorization,"Bearer a.b.c");
 token=null;await assert.rejects(t.leerContinuacion(id),{codigo:"ZX_SESION_INVALIDA"});assert.equal(llamadas.length,1);
 assert.equal((await api(peticion({accion:"leer",jornada_id:id},{authorization:"",cookie:"solo-prueba=1"}))).status,401);
 assert.throws(()=>crearTransporteContinuacionHttp({obtenerToken:()=>jwt,previewProtegida:"true"}),/no configurado/);
});
