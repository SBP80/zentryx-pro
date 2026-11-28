// V1002 - Pruebas obligatorias de instantes y cálculo laboral, sin datos reales.
import test from "node:test";
import assert from "node:assert/strict";
import {prepararMovimiento,reconstruirEstado} from "../../src/core/fichaje_offline_estado.mjs";
import {resumenJornadaLocal,planHorasExtraLocal} from "../../src/core/fichaje_offline_resumen.mjs";
const U="ficticio",J="00000000-0000-4000-8000-000000000001";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const evento=(tipo,n,created_at)=>({operacion_id:uuid(n),jornada_operacion_id:J,usuario_id:U,tipo,created_at});
const preparar=(eventos,accion)=>prepararMovimiento({eventos,usuarioActual:U,jornadaOperacion:J,accion,entradaAutorizada:true});
const grupo=(a,b,objetivo=28800,datos={})=>({jornada:{operacion_id:J,usuario_id:U,entrada:a,segundos_objetivo:objetivo,config_precio_extra:18,config_precio_extra_festiva:24,...datos},eventos:[evento("entrada",2,a),evento("salida",3,b)]});
test("turno que cruza medianoche calcula ocho horas reales",()=>{
 const g=grupo("2026-11-28T22:00:00+01:00","2026-11-29T06:00:00+01:00");
 assert.equal(resumenJornadaLocal(g).segundos_trabajados,28800);assert.equal(planHorasExtraLocal(g).accion,"ninguna");
});
test("cambio de hora de marzo: ocho horas de reloj son siete transcurridas",()=>{
 const g=grupo("2026-03-28T22:00:00+01:00","2026-03-29T06:00:00+02:00");
 assert.equal(resumenJornadaLocal(g).segundos_trabajados,25200);assert.equal(resumenJornadaLocal(g).minutos_faltantes,60);
});
test("cambio de hora de octubre: ocho horas de reloj son nueve transcurridas",()=>{
 const g=grupo("2026-10-24T22:00:00+02:00","2026-10-25T06:00:00+01:00");
 assert.equal(resumenJornadaLocal(g).segundos_trabajados,32400);assert.equal(planHorasExtraLocal(g).datos.minutos,60);assert.equal(planHorasExtraLocal(g).datos.importe,18);
});
test("turno nocturno con pausa que cruza medianoche conserva las duraciones",()=>{
 const g=grupo("2026-11-28T22:00:00+01:00","2026-11-29T07:15:00+01:00");
 g.eventos=[g.eventos[0],evento("inicio_descanso",4,"2026-11-28T23:55:00+01:00"),evento("fin_descanso",5,"2026-11-29T00:10:00+01:00"),evento("inicio_comida",6,"2026-11-29T03:00:00+01:00"),evento("fin_comida",7,"2026-11-29T04:00:00+01:00"),g.eventos[1]];
 const r=resumenJornadaLocal(g);assert.equal(r.minutos_trabajados,480);assert.equal(r.minutos_descanso,15);assert.equal(r.minutos_comida,60);assert.equal(r.minutos_extra,0);
});
test("un reintento con la misma hora expresada en otra zona conserva el movimiento",()=>{
 const a=evento("entrada",2,"2026-11-28T08:00:00.000123+01:00");
 const r=preparar([a],{...a,created_at:"2026-11-28T07:00:00.000123Z"});assert.equal(r.repetido,true);assert.equal(r.evento,a);
});
test("regresión: fecha de calendario inexistente no se normaliza automáticamente",()=>{
 const a=evento("entrada",2,"2026-02-30T08:00:00Z");
 assert.throws(()=>preparar([],a),{codigo:"ZX_FECHA_INVALIDA"});
});
test("regresión: fecha sin zona horaria no depende del navegador",()=>{
 assert.throws(()=>preparar([],evento("entrada",2,"2026-11-28T08:00:00")),{codigo:"ZX_FECHA_INVALIDA"});
});
test("regresión: reintento que difiere en un microsegundo no es idéntico",()=>{
 const a=evento("entrada",2,"2026-11-28T07:00:00.000123Z");
 assert.throws(()=>preparar([a],{...a,created_at:"2026-11-28T07:00:00.000124Z"}),{codigo:"ZX_CONFLICTO_OPERACION"});
});
test("regresión: retroceso dentro del mismo milisegundo no se guarda",()=>{
 const a=evento("entrada",2,"2026-11-28T07:00:00.000999Z"),b=evento("salida",3,"2026-11-28T07:00:00.000001Z");
 assert.throws(()=>preparar([a],b),{codigo:"ZX_RELOJ_INVALIDO"});
});
test("regresión: historial con retroceso inferior al milisegundo se rechaza al reconstruir",()=>{
 const a=evento("entrada",2,"2026-11-28T07:00:00.000999Z"),b=evento("salida",3,"2026-11-28T07:00:00.000001Z");
 assert.throws(()=>reconstruirEstado([a,b],U,J),{codigo:"ZX_HISTORIAL_INVALIDO"});
});

test("calendario gregoriano: año bisiesto válido y fechas imposibles rechazadas",()=>{
 assert.equal(preparar([],evento("entrada",2,"2024-02-29T08:00:00Z")).estado,"dentro");
 for(const fecha of ["2026-02-29T08:00:00Z","1900-02-29T08:00:00Z","2026-04-31T08:00:00Z","2026-11-28T24:00:00Z","2026-11-28T08:00:60Z","2026-11-28T08:00:00+25:00","2026-11-28T08:00:00.1234567Z"])
  assert.throws(()=>preparar([],evento("entrada",2,fecha)),{codigo:"ZX_FECHA_INVALIDA"});
 assert.equal(preparar([],evento("entrada",2,"2000-02-29T08:00:00Z")).estado,"dentro");
});
test("el resultado público conserva los milisegundos y el instante original de cada movimiento",()=>{
 const a=evento("entrada",2,"2026-11-28T07:00:00.000123Z"),b=evento("salida",3,"2026-11-28T07:00:00.000124Z");
 assert.deepEqual(preparar([a],b).evento,b);assert.equal(reconstruirEstado([a,b],U,J).ultimo,Date.parse(b.created_at));
});
