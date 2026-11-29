// ZX Fichaje local: pruebas puras; nunca utiliza almacenamiento de producción.
import test from "node:test";
import assert from "node:assert/strict";
import {estadoInicial,registrar,revisar,resumen,fechaLocal} from "./motor.mjs";
const uuid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
let contador=0;
const evento=(d,tipo,fecha,festivo=false)=>registrar(d,{tipo,fecha,id:uuid(++contador),jornadaId:uuid(++contador),festivo});
test("sin comida: 08 a 16 completa 8 horas",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"salida","2026-11-30T15:00:00Z");const r=resumen(d,"2026-11-30","2026-11-30T15:00:00Z");assert.equal(r.trabajo,28800);assert.equal(r.extra,0);});
test("comida real de una hora: 08 a 17 completa 8 horas",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"inicio_comida","2026-11-30T13:00:00Z");d=evento(d,"fin_comida","2026-11-30T14:00:00Z");d=evento(d,"salida","2026-11-30T16:00:00Z");const r=resumen(d,"2026-11-30","2026-11-30T16:00:00Z");assert.equal(r.comida,3600);assert.equal(r.trabajo,28800);});
test("90 minutos extra normales son 22,50 euros",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"salida","2026-11-30T16:30:00Z");assert.equal(resumen(d,"2026-11-30","2026-11-30T16:30:00Z").importe,22.5);});
test("sábado 2 horas son 40 euros",()=>{let d=evento(estadoInicial(),"entrada","2026-12-05T07:00:00Z");d=evento(d,"salida","2026-12-05T09:00:00Z");assert.equal(resumen(d,"2026-12-05","2026-12-05T09:00:00Z").importe,40);});
test("festivo marcado en día laborable",()=>{let d=evento(estadoInicial(),"entrada","2026-12-08T07:00:00Z",true);d=evento(d,"salida","2026-12-08T09:00:00Z");assert.equal(resumen(d,"2026-12-08","2026-12-08T09:00:00Z").importe,40);});
test("dos jornadas mismo día comparten objetivo",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"salida","2026-11-30T11:00:00Z");d=evento(d,"entrada","2026-11-30T12:00:00Z");d=evento(d,"salida","2026-11-30T17:00:00Z");assert.equal(resumen(d,"2026-11-30","2026-11-30T17:00:00Z").importe,15);});
test("no acepta salida sin entrada o doble entrada",()=>{assert.throws(()=>evento(estadoInicial(),"salida","2026-11-30T07:00:00Z"));let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");assert.throws(()=>evento(d,"entrada","2026-11-30T08:00:00Z"));});
test("reloj atrasado no altera historial",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");assert.throws(()=>evento(d,"salida","2026-11-30T06:00:00Z"));assert.equal(revisar(d).estado,"dentro");});
test("salida después de medianoche no pierde registro y exige revisar",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T22:00:00Z");d=evento(d,"salida","2026-12-01T01:00:00Z");assert.equal(revisar(d).estado,"fuera");assert.equal(resumen(d,"2026-11-30","2026-12-01T01:00:00Z").revision,true);});
test("descanso no remunerado",()=>{let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"inicio_descanso","2026-11-30T09:00:00Z");d=evento(d,"fin_descanso","2026-11-30T09:15:00Z");d=evento(d,"salida","2026-11-30T15:15:00Z");assert.equal(resumen(d,"2026-11-30","2026-11-30T15:15:00Z").trabajo,28800);});
test("fecha de Madrid cerca de medianoche",()=>assert.equal(fechaLocal("2026-11-30T23:30:00Z"),"2026-12-01"));
test("archivo corrupto o clasificación contradictoria no se sobreescribe",()=>{assert.throws(()=>revisar({version:2}));let d=evento(estadoInicial(),"entrada","2026-11-30T07:00:00Z");d=evento(d,"salida","2026-11-30T11:00:00Z");assert.throws(()=>evento(d,"entrada","2026-11-30T12:00:00Z",true));});
