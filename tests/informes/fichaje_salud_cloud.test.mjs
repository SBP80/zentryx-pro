import test from "node:test";
import assert from "node:assert/strict";
import {crearComprobacionCloud} from "../../server/fichaje/salud_cloud.mjs";
const url="https://pruebas.invalid/api/salud";
test("Salud Cloud no declara conexión si falla el arranque y no expone detalles",async()=>{
 const h=crearComprobacionCloud({arrancar:async()=>{throw Error("dato confidencial");}});
 const r=await h(new Request(url));
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,entorno:"pruebas",codigo:"ZX_SERVIDOR_NO_DISPONIBLE"});assert.equal(r.headers.get("cache-control"),"no-store, private");
});
test("Salud Cloud comprueba acceso sin token y cierra pools",async()=>{
 let cierres=0;const h=crearComprobacionCloud({arrancar:async()=>({atender:async r=>{assert.equal(r.headers.get("authorization"),null);return new Response(null,{status:401});},cerrarPools:async()=>{cierres++;}})});
 const r=await h(new Request(url));assert.equal(r.status,200);assert.equal((await r.json()).ok,true);assert.equal(cierres,1);
});
test("Salud Cloud rechaza parámetros, escritura y API sin protección",async()=>{
 let arranques=0,cierres=0;const h=crearComprobacionCloud({arrancar:async()=>{arranques++;return {atender:async()=>new Response(null,{status:200}),cerrarPools:async()=>{cierres++;}};}});
 assert.equal((await h(new Request(url+"?a=1"))).status,404);assert.equal((await h(new Request(url,{method:"POST"}))).status,405);assert.equal(arranques,0);
 assert.equal((await h(new Request(url))).status,503);assert.equal(cierres,1);
});
