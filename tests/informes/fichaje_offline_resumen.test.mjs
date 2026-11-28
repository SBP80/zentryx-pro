import test from "node:test";
import assert from "node:assert/strict";
import {resumenJornadaLocal,planHorasExtraLocal} from "../../src/core/fichaje_offline_resumen.mjs";
const J="00000000-0000-4000-8000-000000000001",U="ficticio";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const evento=(tipo,n,h)=>({operacion_id:uuid(n),jornada_operacion_id:J,usuario_id:U,tipo,created_at:"2026-11-28T"+h+"Z"});
function grupo(objetivo=28800,datos={}){
 return {jornada:{operacion_id:J,usuario_id:U,entrada:"2026-11-28T07:00:00Z",segundos_objetivo:objetivo,config_precio_extra:18,config_precio_extra_festiva:24,...datos},eventos:[evento("entrada",2,"07:00:00"),evento("inicio_descanso",3,"09:00:00"),evento("fin_descanso",4,"09:15:00"),evento("inicio_comida",5,"13:00:00"),evento("fin_comida",6,"14:00:00"),evento("salida",7,"16:15:00")]};
}
test("8 horas de trabajo, 15 min de descanso y 60 min de comida",()=>{
 const r=resumenJornadaLocal(grupo());assert.equal(r.segundos_trabajados,28800);assert.equal(r.minutos_descanso,15);assert.equal(r.minutos_comida,60);assert.equal(r.minutos_extra,0);assert.equal(r.estado,"cerrada");
});
test("objetivo personalizado de 7 horas y 30 min calcula 30 min extra",()=>{
 const g=grupo(27000),r=resumenJornadaLocal(g);assert.equal(r.segundos_extra,1800);assert.deepEqual(planHorasExtraLocal(g),{accion:"crear",datos:{minutos:30,horas_decimal:0.5,precio_hora:18,importe:9,tipo:"normal",observacion:""}});
});
test("objetivo superior calcula tiempo faltante y no crea extra",()=>{
 const g=grupo(32400);assert.equal(resumenJornadaLocal(g).minutos_faltantes,60);assert.equal(planHorasExtraLocal(g).accion,"ninguna");
});
test("festivo usa objetivo cero y tarifa festiva histórica",()=>{
 const g=grupo(0,{es_festivo:true,tipo_festivo:"nacional"});assert.equal(resumenJornadaLocal(g).minutos_extra,480);assert.equal(planHorasExtraLocal(g).datos.importe,192);
});
test("objetivo cero explícito no se sustituye por horario habitual",()=>{
 const g=grupo(0,{config_minutos_dia:480,config_copiada_en:"2026-11-28T07:00:00Z"});assert.equal(resumenJornadaLocal(g).segundos_objetivo,0);
});
test("objetivo ausente, inválido o contradictorio no se inventa",()=>{
 for(const v of [null,-1,NaN,"28800"])assert.throws(()=>resumenJornadaLocal(grupo(v)),{codigo:"ZX_OBJETIVO_INVALIDO"});
 assert.throws(()=>resumenJornadaLocal(grupo(28800,{es_festivo:true})),{codigo:"ZX_OBJETIVO_INVALIDO"});
});
test("no cierra ni calcula importes definitivos de jornada abierta",()=>{
 const g=grupo();g.eventos.pop();assert.throws(()=>resumenJornadaLocal(g),{codigo:"ZX_JORNADA_ABIERTA"});
});
test("preserva tarifa anterior y no modifica registros pagados",()=>{
 const g=grupo(27000);assert.equal(planHorasExtraLocal(g,{estado:"validada",precio_hora:22}).datos.importe,11);
 for(const estado of ["pagada","cobrada","cobrada_trabajador"])assert.equal(planHorasExtraLocal(g,{estado,precio_hora:22}).accion,"conservar");
});
test("sin minutos extra elimina solo un registro no pagado",()=>{
 assert.equal(planHorasExtraLocal(grupo(),{estado:"pendiente_trabajador"}).accion,"eliminar");assert.equal(planHorasExtraLocal(grupo(),{estado:"pagada"}).accion,"conservar");
});
test("tarifa no verificada no produce un importe falso",()=>{
 assert.throws(()=>planHorasExtraLocal(grupo(27000,{config_precio_extra:null})),{codigo:"ZX_PRECIO_INVALIDO"});
});
test("redondea segundos por tramo igual que Fichaje V3168",()=>{
 const g=grupo(0);g.eventos=[evento("entrada",2,"07:00:00.900"),evento("inicio_descanso",3,"07:00:02.100"),evento("fin_descanso",4,"07:00:03.900"),evento("salida",5,"07:00:05.100")];
 assert.throws(()=>resumenJornadaLocal(g),{codigo:"ZX_CONFLICTO_JORNADA"});
 g.jornada.entrada=g.eventos[0].created_at;
 const r=resumenJornadaLocal(g);assert.equal(r.segundos_trabajados,2);assert.equal(r.segundos_descanso,1);assert.equal(r.minutos_extra,0);
});

test("microsegundos de PostgreSQL no suman un segundo inexistente",()=>{
 const g=grupo(0);g.eventos=[evento("entrada",2,"07:00:00.000999"),evento("salida",3,"07:00:01.000000")];
 g.jornada.entrada="2026-11-28T08:00:00.000999+01:00";
 assert.equal(resumenJornadaLocal(g).segundos_trabajados,0);
});
test("la entrada debe coincidir incluso por debajo del milisegundo",()=>{
 const g=grupo(0);g.eventos=[evento("entrada",2,"07:00:00.000999"),evento("salida",3,"07:00:01")];
 g.jornada.entrada="2026-11-28T07:00:00.000998Z";
 assert.throws(()=>resumenJornadaLocal(g),{codigo:"ZX_CONFLICTO_JORNADA"});
});
test("un movimiento anterior en el mismo milisegundo no produce un cálculo válido",()=>{
 const g=grupo(0);g.eventos=[evento("entrada",2,"07:00:00.000999"),evento("salida",3,"07:00:00.000000")];
 g.jornada.entrada=g.eventos[0].created_at;
 // V1003 rechaza antes, al reconstruir el historial, sin llegar al cálculo.
 assert.throws(()=>resumenJornadaLocal(g),{codigo:"ZX_HISTORIAL_INVALIDO"});
});
