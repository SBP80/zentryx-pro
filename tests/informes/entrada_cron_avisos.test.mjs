import test from "node:test";
import assert from "node:assert/strict";
import {crearEntradaCronAvisos,permisoEnvio} from "../../server/informes/entrada_cron_avisos.mjs";
const now=Date.parse("2026-11-30T07:00:00Z");
const token="a".repeat(64),huella="b".repeat(64);
const resumen={estado:"completado",trabajadores:1,omitidos:0,aceptados:1,fallidos:0,inciertos:0,errores:0};
function entorno(){
 const st={cfg:{token,huella,modo:"desactivado"},prep:0,envios:0,antesPreparar:null,resultado:resumen};
 const api=crearEntradaCronAvisos({reloj:()=>now,leerConfiguracion:async()=>st.cfg,async preparar(c){
  st.prep++;assert.equal(c.huella,huella);if(st.antesPreparar)st.antesPreparar(c);
  return {async ejecutar(){st.envios++;return st.resultado;}};
 }});
 return {st,api};
}
const req=(t=token,extra={},body)=>new Request("https://example.invalid/funcion",{method:"POST",headers:{"x-zx-cron-token":t,...extra},body});
test("01 desactivado comprueba disponibilidad pero no ejecuta",async()=>{
 const e=entorno();const r=await e.api(req(token,{},JSON.stringify({enviar:true,modo:"piloto"})));assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,version:1,estado:"desactivado",preparado:true});assert.equal(e.st.envios,0);assert.equal(e.st.prep,1);
});
test("02 token incorrecto y origen navegador no acceden al servicio",async()=>{
 const e=entorno();assert.equal((await e.api(req("c".repeat(64)))).status,401);assert.equal((await e.api(req(token,{origin:"https://example.invalid"}))).status,405);assert.equal((await e.api(new Request("https://example.invalid/funcion",{method:"POST"}))).status,401);assert.equal(e.st.prep,0);
});
test("03 piloto limitado temporalmente y requiere autorización explícita",()=>{
 const c={token,huella,modo:"piloto",hasta:new Date(now+86400000).toISOString()};
 assert.equal(permisoEnvio(c,now),true);
 for(const x of [{...c,modo:"desactivado"},{...c,hasta:new Date(now).toISOString()},{...c,hasta:new Date(now+8*86400000).toISOString()},{...c,hasta:null},{...c,huella:"falsa"}])assert.equal(permisoEnvio(x,now),false);
});
test("04 modo piloto autorizado permite ejecución",async()=>{
 const e=entorno();e.st.cfg={...e.st.cfg,modo:"piloto",hasta:new Date(now+86400000).toISOString()};const r=await e.api(req());assert.equal(r.status,200);assert.equal(e.st.envios,1);
});
test("05 retirada de permiso entre preparación y ejecución impide envío",async()=>{
 const e=entorno();e.st.cfg={...e.st.cfg,modo:"piloto",hasta:new Date(now+86400000).toISOString()};e.st.antesPreparar=()=>{e.st.cfg={...e.st.cfg,modo:"desactivado"};};assert.equal((await e.api(req())).status,409);assert.equal(e.st.envios,0);
});
test("06 fallo o resultado incierto no se comunica como éxito",async()=>{
 const e=entorno();e.st.cfg={...e.st.cfg,modo:"piloto",hasta:new Date(now+86400000).toISOString()};e.st.resultado={...resumen,aceptados:0,inciertos:1,privado:"secreto"};const r=await e.api(req());assert.equal(r.status,503);assert.equal((await r.json()).privado,undefined);
});
test("07 no se ejecuta una autorización vencida",async()=>{
 const e=entorno();e.st.cfg={...e.st.cfg,modo:"piloto",hasta:new Date(now-1).toISOString()};assert.equal((await e.api(req())).status,409);assert.equal(e.st.prep,0);
});
