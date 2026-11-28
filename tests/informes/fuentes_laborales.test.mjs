import test from "node:test";
import assert from "node:assert/strict";
import {resolverHorarioAvisos,aplicaFestivoAvisos,crearFuentesLaboralesAvisos} from "../../server/informes/fuentes_laborales.mjs";
const ahora="2026-11-27T16:05:00Z",fecha="2026-11-27",now=Date.parse(ahora);
const p={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"empresa-a"};
const base={viernes:480,pais:"España",comunidad:"Madrid",provincia:"Madrid",localidad:"Municipio A"};
const personal={viernes:360,hora_entrada:"08:00:00",hora_salida:"17:00:00",laboral_meta:{version:1,hereda_jornada:true,hereda_calendario:true}};
function entorno(){
 const llamadas=[],estado={usuario:[{id:p.usuario_id,empresa_id:p.empresa_id,activo:true,estado:"activo"}],base:[{laboral:base}],horarios:[personal],festivos:[],ausencias:[],anteriores:[],eventos:[],jornadas:[{total:5,abiertas:0}],archivo:[],archivoDisponible:true,error:null};
 let liberado=0;
 const pool={async connect(){return {async query(sql,params){llamadas.push({sql,params});if(estado.error&&sql.includes(estado.error))throw Error("fallo simulado");let rows=[];
 if(sql.includes("to_regclass("))return {rows:[{disponible:estado.archivoDisponible}]};
 for(const [tabla,k] of [["public.usuarios","usuario"],["public.config_empresa","base"],["public.horarios_usuario","horarios"],["public.festivos","festivos"],["public.solicitudes_laborales","ausencias"],["public.fichajes","eventos"],["public.informes_semanales_archivo","archivo"]])if(sql.includes(tabla))rows=estado[k];
 if(sql.includes("from public.jornadas"))rows=sql.includes("estado='abierta'")?estado.anteriores:estado.jornadas;
 return {rows};},release(){liberado++;}};}};
 return {api:crearFuentesLaboralesAvisos(pool,{reloj:()=>now}),estado,llamadas,get liberado(){return liberado}};
}
test("01 jornada de empresa heredada",()=>{const r=resolverHorarioAvisos(base,personal,fecha);assert.equal(r.objetivoMin,480);assert.equal(r.horario.entrada,"08:00");assert.equal(r.horario.salida,"17:00");});
test("02 jornada propia y calendario propio",()=>{const r=resolverHorarioAvisos(base,{...personal,laboral_meta:{version:1,hereda_jornada:false,jornada_propia:{viernes:300},hereda_calendario:false,calendario_propio:{localidad:"Municipio B"}}},fecha);assert.equal(r.objetivoMin,300);assert.equal(r.geo.localidad,"Municipio B");});
test("03 horas ausentes no se inventan",()=>{const r=resolverHorarioAvisos(base,{viernes:480},fecha);assert.deepEqual(r.horario,{entrada:null,salida:null,inicio_comida:null,fin_comida:null});});
test("04 jornada cero válida y jornada sin datos rechazada",()=>{assert.equal(resolverHorarioAvisos({viernes:0},null,fecha).objetivoMin,0);assert.throws(()=>resolverHorarioAvisos({},null,fecha),/sin configurar/);});
test("05 festivos por ámbito geográfico",()=>{assert.equal(aplicaFestivoAvisos({ambito:"nacional",pais:"España"},base),true);assert.equal(aplicaFestivoAvisos({ambito:"local",localidad:"municipio a"},base),true);assert.equal(aplicaFestivoAvisos({ambito:"local",localidad:"Municipio B"},base),false);assert.equal(aplicaFestivoAvisos({ambito:"nacional",pais:"otro"},base),false);});
test("06 lectura de solo consulta, parámetros y liberación",async()=>{const e=entorno();const r=await e.api.leerContexto(p,{ahora});assert.equal(r.contexto.objetivoMin,480);assert.equal(r.informes.normales.desde,"2026-11-23");assert.equal(r.informes.normales.tieneDatos,true);assert.equal(r.informes.normales.pendiente,true);assert.equal(r.informes.extras,undefined);assert.equal(e.llamadas[0].sql,"begin isolation level repeatable read read only");assert.equal(e.llamadas.at(-1).sql,"commit");assert.equal(e.liberado,1);assert.ok(e.llamadas.every(x=>!/\b(insert|update|delete)\b/i.test(x.sql)));assert.ok(e.llamadas.some(x=>x.params?.includes(p.usuario_id)));});
test("07 ausencia y festivo bloquean fichajes",async()=>{const e=entorno();e.estado.ausencias=[{}];e.estado.festivos=[{ambito:"nacional"}];const r=await e.api.leerContexto(p,{ahora});assert.equal(r.contexto.ausencia,true);assert.equal(r.contexto.festivo,true);assert.equal(r.contexto.bloquearFichaje,true);});
test("08 informe ya enviado no se recuerda",async()=>{const e=entorno();e.estado.archivo=[{estado:"enviado"}];const r=await e.api.leerContexto(p,{ahora});assert.equal(r.informes.normales.pendiente,false);});
test("09 jornada abierta impide aviso de informe",async()=>{const e=entorno();e.estado.jornadas=[{total:5,abiertas:1}];const r=await e.api.leerContexto(p,{ahora});assert.equal(r.informes.normales.sinJornadasAbiertas,false);});
test("10 trabajador inactivo no se evalúa",async()=>{const e=entorno();e.estado.usuario[0].activo=false;assert.equal(await e.api.leerContexto(p,{ahora}),null);assert.equal(e.llamadas.at(-1).sql,"rollback");assert.equal(e.liberado,1);});
test("11 fallo de consulta no equivale a ausencia de festivos",async()=>{const e=entorno();e.estado.error="public.festivos";await assert.rejects(e.api.leerContexto(p,{ahora}),/fallo simulado/);assert.equal(e.llamadas.at(-1).sql,"rollback");assert.equal(e.liberado,1);});
test("12 horario duplicado o jornada anterior abierta se omite",async()=>{const e=entorno();e.estado.horarios=[personal,personal];await assert.rejects(e.api.leerContexto(p,{ahora}),/varios horarios/);e.estado.horarios=[personal];e.estado.anteriores=[{}];await assert.rejects(e.api.leerContexto(p,{ahora}),/anterior abierta/);});
test("13 conserva hora de fichajes y no incluye datos privados ajenos",async()=>{const e=entorno();e.estado.eventos=[{tipo:"entrada",created_at:"2026-11-27T07:00:00Z",lat:40}];const r=await e.api.leerContexto(p,{ahora});assert.deepEqual(r.eventos,[{tipo:"entrada",created_at:"2026-11-27T07:00:00.000Z"}]);});
test("14 identidad no verificada se rechaza antes de consultar",async()=>{const e=entorno();await assert.rejects(e.api.leerContexto({...p,verificado:false},{ahora}),/Identidad/);assert.equal(e.llamadas.length,0);});

test("15 archivo aún no instalado: conserva la lectura laboral y no propone documentos",async()=>{const e=entorno();e.estado.archivoDisponible=false;const r=await e.api.leerContexto(p,{ahora});assert.equal(r.contexto.verificado,true);assert.equal(r.contexto.objetivoMin,480);assert.deepEqual(r.informes,{});assert.ok(!e.llamadas.some(x=>x.sql.includes("from public.informes_semanales_archivo")));assert.equal(e.llamadas.at(-1).sql,"commit");});
test("16 fallo al comprobar el archivo no se confunde con tabla ausente",async()=>{const e=entorno();e.estado.error="to_regclass(";await assert.rejects(e.api.leerContexto(p,{ahora}),/fallo simulado/);assert.equal(e.llamadas.at(-1).sql,"rollback");});

test("17 horas personales de comida se leen de la fila existente",async()=>{
 const e=entorno();e.estado.horarios=[{...personal,inicio_comida:"13:30:00",fin_comida:"14:30:00"}];
 const r=await e.api.leerContexto(p,{ahora});
 assert.equal(r.horario.inicio_comida,"13:30");assert.equal(r.horario.fin_comida,"14:30");
 assert.ok(e.llamadas.some(x=>x.sql.includes("inicio_comida::text,fin_comida::text")));
});
test("18 comida parcial o no válida no se confunde con ausencia de horario personal",()=>{
 const r=resolverHorarioAvisos(base,{...personal,inicio_comida:"24:00:00"},fecha);
 assert.equal(r.horario.inicio_comida,"");assert.equal(r.horario.fin_comida,null);
});
