import test from "node:test";
import assert from "node:assert/strict";
import {crearSimuladorAvisos,crearEntradaSimulacion} from "../../server/informes/simulacion_avisos.mjs";
const p={propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"empresa-a"};
const token="a".repeat(64),huella="b".repeat(64);
function entorno(){
 const st={ahora:Date.parse("2026-11-30T07:00:00Z"),destinos:[p],eventos:[],objetivo:480,llamadas:[],envios:0};
 const filas=rows=>({rows});
 const pool={async query(sql,params){st.llamadas.push({sql,params});assert.deepEqual(params,[huella]);return filas(st.destinos);},async connect(){return {async query(sql,params){
 st.llamadas.push({sql,params});
 if(sql.startsWith("begin")||sql==="commit"||sql==="rollback")return filas([]);
 if(sql.includes("public.usuarios"))return filas([{id:p.usuario_id,empresa_id:p.empresa_id,activo:true,estado:"activo"}]);
 if(sql.includes("public.config_empresa"))return filas([{laboral:{lunes:st.objetivo,pais:"España"}}]);
 if(sql.includes("public.horarios_usuario"))return filas([{lunes:st.objetivo,hora_entrada:"08:00:00",hora_salida:"17:00:00",inicio_comida:"14:00:00",fin_comida:"15:00:00"}]);
 if(sql.includes("public.fichajes"))return filas(st.eventos);
 if(sql.includes("public.festivos")||sql.includes("public.solicitudes_laborales")||sql.includes("public.jornadas"))return filas([]);
 throw Error("Consulta inesperada");
 },release(){}};}};
 const simulador=crearSimuladorAvisos({pool,reloj:()=>st.ahora});
 return {st,simulador};
}
test("01 simulación de ambos avisos sin reserva ni escritura",async()=>{
 const e=entorno();assert.deepEqual(await e.simulador.ejecutar(huella),{estado:"simulado",avisos:[{tipo:"entrada",intento:1}],horario_completo:true});
 e.st.ahora+=300000;assert.deepEqual((await e.simulador.ejecutar(huella)).avisos,[{tipo:"entrada",intento:2}]);
 e.st.ahora+=60000;assert.deepEqual((await e.simulador.ejecutar(huella)).avisos,[]);
 assert.ok(e.st.llamadas.every(x=>!(/\b(insert|update|delete|reservar|registrar)\b/i.test(x.sql))));
 assert.ok(e.st.llamadas.some(x=>x.sql==="begin isolation level repeatable read read only"));
});
test("02 fichaje y día no laborable eliminan el aviso",async()=>{
 const e=entorno();e.st.ahora+=300000;e.st.eventos=[{tipo:"entrada",created_at:"2026-11-30T07:03:00Z"}];assert.deepEqual((await e.simulador.ejecutar(huella)).avisos,[]);
 e.st.eventos=[];e.st.objetivo=0;assert.deepEqual((await e.simulador.ejecutar(huella)).avisos,[]);
});
test("03 destino no único o ausente no lee datos laborales",async()=>{
 const e=entorno();e.st.destinos=[p,p];assert.equal((await e.simulador.ejecutar(huella)).estado,"destino_no_disponible");assert.equal(e.st.llamadas.length,1);
 e.st.destinos=[];assert.equal((await e.simulador.ejecutar(huella)).estado,"destino_no_disponible");assert.equal(e.st.llamadas.length,2);
});
test("04 autenticación privada y destino fijado por servidor",async()=>{
 let llamadas=0;const api=crearEntradaSimulacion({leerConfiguracion:async()=>({token,huella}),simulador:{async ejecutar(h){llamadas++;assert.equal(h,huella);return {estado:"simulado",avisos:[]};}}});
 const req=(h={},body)=>new Request("https://example.invalid/funcion",{method:"POST",headers:h,body});
 assert.equal((await api(req())).status,401);assert.equal((await api(req({"x-zx-cron-token":"c".repeat(64)}))).status,401);
 assert.equal((await api(req({"x-zx-cron-token":token,origin:"https://example.invalid"}))).status,405);
 const r=await api(req({"x-zx-cron-token":token},JSON.stringify({huella:"c".repeat(64),enviar:true})));assert.equal(r.status,200);assert.equal((await r.json()).modo,"simulacion");assert.equal(llamadas,1);
});
test("05 error de lectura no expone datos ni genera avisos",async()=>{
 const api=crearEntradaSimulacion({leerConfiguracion:async()=>({token,huella}),simulador:{async ejecutar(){throw Error("privado");}}});
 const r=await api(new Request("https://example.invalid",{method:"POST",headers:{"x-zx-cron-token":token}}));assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,modo:"simulacion"});
});
