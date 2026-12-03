import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {calcularCierre} from "../../server/fichaje/calculo_cierre_candidato_v1001.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const j={estado:"abierta",config_origen:"snapshot_jornada_v1",es_festivo:false,minutos_justificados:0,segundos_objetivo:28800,config_minutos_dia:480,config_precio_extra:15,config_precio_extra_festiva:20,operacion_id:id(90),usuario_id:id(91),empresa_id:"fixture",fecha:"2026-12-01",entrada:"2026-12-01T07:00:00.000Z"};
const ev=(tipo,h,n)=>({tipo,created_at:j.fecha+"T"+h+".000Z",operacion_id:id(n),jornada_operacion_id:j.operacion_id,usuario_id:j.usuario_id,empresa_id:j.empresa_id});
const eventos=[ev("entrada","07:00:00",1),ev("inicio_descanso","09:00:00",2),ev("fin_descanso","09:15:00",3),ev("inicio_comida","12:00:00",4),ev("fin_comida","12:30:00",5),ev("salida","17:00:00",6)];
// Comparación con funciones reales del módulo principal, sin ejecutar DOM ni escrituras.
const original=readFileSync(new URL("../../src/modules/fichaje.js",import.meta.url),"utf8");
const entre=original.slice(original.indexOf("function segundosEntre("),original.indexOf("function toInputFecha("));
const vivo=original.slice(original.indexOf("function calcularEnVivo("),original.indexOf("function resumenDesdeJornada("));
const ref=new Function("ahora",entre+vivo+";return calcularEnVivo;")(()=>{throw Error("No se necesita reloj para cierre");});
test("cierre coincide con cálculo original de trabajo, descanso y comida",()=>{
 const r=calcularCierre({jornada:j,eventos}),v=ref(eventos,"fuera");
 assert.deepEqual([r.datos.segundos_trabajados,r.datos.segundos_descanso,r.datos.segundos_comida],[v.trabajadoSeg,v.descansoSeg,v.comidaSeg]);
 assert.deepEqual([r.ordinario_seg,r.extra.minutos,r.extra.importe],[28800,75,18.75]);assert.equal(r.escritura_permitida,false);
});
test("festivo: objetivo cero y tarifa histórica festiva",()=>assert.equal(calcularCierre({jornada:{...j,es_festivo:true,segundos_objetivo:0},eventos}).extra.importe,185));
test("continuación con objetivo pendiente",()=>assert.equal(calcularCierre({jornada:{...j,segundos_objetivo:7200},eventos}).extra.minutos,435));
test("faltantes y ausencia de extra",()=>{const r=calcularCierre({jornada:j,eventos:[eventos[0],ev("salida","09:00:00",7)]});assert.equal(r.datos.segundos_faltantes,21600);assert.equal(r.extra,null);});
test("redondeo por tramo y no por duración total",()=>{
 const e=eventos.map((x,i)=>({...x,created_at:x.created_at.replace(".000Z",i%2?".900Z":".100Z")}));
 const r=calcularCierre({jornada:{...j,entrada:e[0].created_at},eventos:e}),v=ref(e,"fuera");
 assert.equal(r.datos.segundos_trabajados,v.trabajadoSeg);assert.equal(r.datos.segundos_descanso,v.descansoSeg);assert.equal(r.datos.segundos_comida,v.comidaSeg);
});
for(const [nombre,params,codigo] of [
 ["objetivo cero ambiguo",{jornada:{...j,segundos_objetivo:0},eventos},"ZX_OBJETIVO_CERO_REQUIERE_REVISION"],
 ["ausencia",{jornada:{...j,tipo_ausencia:"permiso"},eventos},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["extra pagada",{jornada:j,eventos,extraExistente:{estado:"pagada"}},"ZX_EXTRA_EXISTENTE_REQUIERE_REVISION"],
 ["jornada abierta",{jornada:j,eventos:eventos.slice(0,-1)},"ZX_CIERRE_INCOMPLETO"],
 ["usuario ajeno",{jornada:j,eventos:eventos.map((x,i)=>i===1?{...x,usuario_id:id(92)}:x)},"ZX_HISTORIAL_INVALIDO"],
 ["duplicado",{jornada:j,eventos:eventos.map((x,i)=>i===1?{...x,operacion_id:eventos[0].operacion_id}:x)},"ZX_HISTORIAL_INVALIDO"],
 ["precisión no admitida",{jornada:j,eventos:eventos.map((x,i)=>i===1?{...x,created_at:x.created_at.replace(".000Z",".000001Z")}:x)},"ZX_PRECISION_REQUIERE_REVISION"]
])test(nombre,()=>assert.throws(()=>calcularCierre(params),{codigo}));
test("conservación de registros",()=>{const antes=JSON.stringify({j,eventos});calcularCierre({jornada:j,eventos});assert.equal(JSON.stringify({j,eventos}),antes);});
