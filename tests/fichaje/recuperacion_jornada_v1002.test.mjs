import test from "node:test";
import assert from "node:assert/strict";
import {huellaJornada,planificarRecuperacion,crearRecuperacionJornada} from "../../server/fichaje/recuperacion_jornada_v1002.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-12-04",ahora="2026-12-06T20:00:00.000Z";
const cuenta={entorno:"pruebas",empresa_id:"allcalor-pruebas",usuario_id:id(90)};
const j={id:id(1),fecha,festivo:false,eventos:[["entrada","07:00"],["inicio_descanso","09:00"],["fin_descanso","09:15"],["inicio_comida","13:00"],["fin_comida","14:00"],["salida","17:00"]].map(([tipo,h],i)=>({id:id(i+2),tipo,fecha:fecha+"T"+h+":00.000Z"}))};
const snapshot={config_dia_semana:"viernes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00:00",config_hora_salida:"17:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:12,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:0,config_precio_extra:15,config_precio_extra_nocturna:20,config_precio_extra_festiva:20,config_pais:"Fixture",config_comunidad:"Fixture",config_provincia:"Fixture",config_localidad:"Fixture",config_convenio:"Fixture"};
const huella=huellaJornada(j,cuenta);
const ci={...cuenta,fecha,revision:1,verificado:true,sin_ausencias:true,festivo:false,tipo_festivo:null,snapshot,evidencia:"ZX_SHA256_JORNADA_V2="+huella};
const base={jornada:j,cuenta,condiciones:ci,ahora};
test("recupera seis fichajes del día original con descanso, comida e importe",()=>{const p=planificarRecuperacion(base);assert.equal(p.jornada.fecha,fecha);assert.equal(p.jornada.estado,"cerrada");assert.equal(p.jornada.segundos_trabajados,31500);assert.equal(p.jornada.segundos_descanso,900);assert.equal(p.jornada.segundos_comida,3600);assert.equal(p.jornada.segundos_extra,2700);assert.equal(p.extra.importe,11.25);assert.equal(p.eventos.length,6);assert.equal(p.escritura_permitida,false);});
test("no altera el origen",()=>{const before=JSON.stringify(base);planificarRecuperacion(base);assert.equal(JSON.stringify(base),before);});
for(const [nombre,v,codigo] of [
 ["sin condiciones",{condiciones:null},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["otra cuenta",{cuenta:{...cuenta,usuario_id:id(99)}},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["sin aprobación",{condiciones:{...ci,evidencia:""}},"ZX_HUELLA_NO_CONFIRMADA"],
 ["evento cambiado",{jornada:{...j,eventos:j.eventos.map((e,i)=>i===1?{...e,fecha:fecha+"T09:01:00.000Z"}:e)}},"ZX_HUELLA_NO_CONFIRMADA"],
 ["día actual",{ahora:fecha+"T21:00:00.000Z"},"ZX_JORNADA_INVALIDA"],
 ["día futuro",{ahora:"2026-12-03T20:00:00.000Z"},"ZX_JORNADA_INVALIDA"],
 ["sin cierre",{jornada:{...j,eventos:j.eventos.slice(0,-1)}},"ZX_CIERRE_INCOMPLETO"],
 ["jornada excesiva",{condiciones:{...ci,snapshot:{...snapshot,config_jornada_max_horas:8}}},"ZX_JORNADA_MAXIMA"],
 ["tarifa sin verificar",{condiciones:{...ci,snapshot:{...snapshot,config_precio_extra:null}}},"ZX_CONFIG_INVALIDA"]
])test(nombre,()=>assert.throws(()=>planificarRecuperacion({...base,...v}),{codigo}));
function fixture({conflicto=false,perder=false,incompleto=false}={}){
 const consultas=[];let fin=false;
 const conectar=async()=>({end:async()=>{fin=true},query:async(sql,args)=>{
 consultas.push(sql);
 if(sql.startsWith("SELECT current_user"))return {rows:[{rol:"zx_fichaje_importacion_prueba",login:"zx_fichaje_importacion_prueba"}]};
 if(sql.startsWith("SELECT u.id"))return {rows:[{usuario_id:cuenta.usuario_id,empresa_id:cuenta.empresa_id,usuario:"fixture",nombre:"Fixture"}]};
 if(sql.startsWith("SELECT to_char"))return {rows:[{ahora}]};
 if(sql.includes("pg_try_advisory"))return {rows:[{adquirido:true}]};
 if(sql.startsWith("SELECT usuario_id::text"))return {rows:[ci]};
 if(sql.startsWith("SELECT EXISTS"))return {rows:[{conflicto}]};
 if(sql.startsWith("INSERT INTO public.jornadas"))return {rowCount:1,rows:[{id:"1"}]};
 if(sql.startsWith("INSERT INTO public.fichajes"))return {rowCount:incompleto?5:6,rows:[]};
 if(sql.startsWith("INSERT INTO public.horas_extra_pro"))return {rowCount:1,rows:[]};
 if(sql==="COMMIT"&&perder)throw Error("respuesta perdida");
 return {rows:[]};
 }});
 const verificar=async()=>({sub:id(91),session_id:id(92),role:"authenticated",is_anonymous:false});
 return {consultas,fin:()=>fin,crear:(habilitarConfirmacion=false)=>crearRecuperacionJornada({verificar,conectar,habilitarConfirmacion})};
}
const confirmar={accion:"confirmar",jornada:j,huella,revision:1};
test("revisión no escribe y termina la transacción",async()=>{const f=fixture();const r=await f.crear()({token:"fixture",body:{accion:"revisar",jornada:j}});assert.equal(r.body.codigo,"ZX_REVISION_CORRECTA");assert.equal(f.consultas.some(q=>q.startsWith("INSERT")),false);assert.equal(f.consultas.at(-1),"ROLLBACK");assert.ok(f.fin());});
test("envío desactivado por defecto",async()=>{const f=fixture();assert.equal((await f.crear()({token:"fixture",body:confirmar})).body.codigo,"ZX_CONFIRMACION_DESACTIVADA");assert.equal(f.consultas.length,0);});
test("confirmación completa: una transacción, seis movimientos",async()=>{const f=fixture();const r=await f.crear(true)({token:"fixture",body:confirmar});assert.equal(r.body.codigo,"ZX_IMPORTACION_GUARDADA");assert.equal(r.body.resultado.fichajes,6);assert.equal(f.consultas.filter(q=>q.startsWith("INSERT")).length,3);assert.equal(f.consultas.at(-1),"COMMIT");});
test("coincidencias bloquean toda inserción",async()=>{const f=fixture({conflicto:true});assert.equal((await f.crear(true)({token:"fixture",body:confirmar})).body.codigo,"ZX_COINCIDENCIAS");assert.equal(f.consultas.some(q=>q.startsWith("INSERT")),false);});
test("inserción parcial revierte",async()=>{const f=fixture({incompleto:true});assert.equal((await f.crear(true)({token:"fixture",body:confirmar})).body.codigo,"ZX_ESCRITURA_INCOMPLETA");assert.equal(f.consultas.at(-1),"ROLLBACK");assert.equal(f.consultas.includes("COMMIT"),false);});
test("respuesta perdida exige cotejo, no reintenta",async()=>{const f=fixture({perder:true});assert.equal((await f.crear(true)({token:"fixture",body:confirmar})).body.codigo,"ZX_CONFIRMACION_INCIERTA");assert.equal(f.consultas.filter(q=>q==="COMMIT").length,1);});

test("copia antigua de dos eventos conserva parámetros no configurados y cálculo",()=>{
 const jornada={...j,eventos:[{...j.eventos[0],fecha:fecha+"T07:00:00.500Z"},{...j.eventos.at(-1),fecha:fecha+"T19:03:20.000Z"}]};
 const snap={...snapshot,config_hora_entrada:null,config_hora_salida:null,config_jornada_max_horas:0,config_precio_extra_nocturna:null};
 const condiciones={...ci,snapshot:snap,evidencia:"ZX_SHA256_JORNADA_V2="+huellaJornada(jornada,cuenta)};
 const p=planificarRecuperacion({...base,jornada,condiciones});
 assert.equal(p.jornada.config_hora_entrada,null);
 assert.equal(p.jornada.config_hora_salida,null);
 assert.equal(p.jornada.config_jornada_max_horas,0);
 assert.equal(p.jornada.config_precio_extra_nocturna,null);
 assert.equal(p.jornada.segundos_trabajados,43399);
 assert.equal(p.jornada.minutos_extra,243);
 assert.equal(p.extra.importe,60.75);
 assert.equal(p.eventos.length,2);
});
test("la compatibilidad antigua no se aplica a una copia con pausas",()=>{
 const condiciones={...ci,snapshot:{...snapshot,config_jornada_max_horas:0}};
 assert.throws(()=>planificarRecuperacion({...base,condiciones}),{codigo:"ZX_CONFIG_INVALIDA"});
});
test("copia antigua con tarifa ordinaria ausente sigue bloqueada",()=>{
 const jornada={...j,eventos:[j.eventos[0],j.eventos.at(-1)]};
 const condiciones={...ci,snapshot:{...snapshot,config_hora_entrada:null,config_hora_salida:null,config_jornada_max_horas:0,config_precio_extra_nocturna:null,config_precio_extra:null},evidencia:"ZX_SHA256_JORNADA_V2="+huellaJornada(jornada,cuenta)};
 assert.throws(()=>planificarRecuperacion({...base,jornada,condiciones}),{codigo:"ZX_CONFIG_INVALIDA"});
});
