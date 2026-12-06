import test from "node:test";
import assert from "node:assert/strict";
import {crearRecuperacionLocal} from "../../pruebas/fichaje-local/src/core/recuperacion_local_v1007.mjs";
import {estadoInicial,registrar} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const s={entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(90),usuario_id:id(91),generacion:"1"};
const dia="2026-12-04",ahora="2026-12-06T20:00:00.000Z";
let local=estadoInicial();
for(const [i,t] of ["entrada","inicio_descanso","fin_descanso","inicio_comida","fin_comida","salida"].entries())local=registrar(local,{tipo:t,id:id(i+2),jornadaId:id(1),fecha:dia+"T"+String(8+i).padStart(2,"0")+":00:00.000Z",festivo:false});
const vinculaciones=local.jornadas.flatMap(j=>j.eventos.map(e=>({operacion_id:e.id,jornada_id:j.id,propietario:s.propietario,usuario_id:s.usuario_id,empresa_id:s.empresa_id,tipo:e.tipo,fecha:e.fecha})));
function fixture({habilitar=false,confirma=true,perdida=false,revisionFalla=false}={}){
 let jornadas=[],calls=[],online=true;const original=JSON.stringify({local,vinculaciones});
 const api=crearRecuperacionLocal({sesion:()=>s,leerLocal:async()=>({local,vinculaciones}),leerServidor:async()=>({...s,version:1,leida_en:ahora,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas}),online:()=>online,ahora:()=>ahora,habilitar,peticion:async(b,g)=>{
 assert.equal(g,s.generacion);calls.push(b.accion);
 if(b.accion==="revisar"){if(revisionFalla)return {status:409,body:{codigo:"ZX_CONDICIONES_NO_VERIFICADAS"}};return {status:200,body:{codigo:"ZX_REVISION_CORRECTA",guardado:false,resultado:{fecha:dia,fichajes:6,huella:"a".repeat(64),revision:1}}};}
 if(confirma)jornadas=structuredClone(local.jornadas);
 if(perdida)throw Error("respuesta perdida");
 return {status:confirma?200:409,body:{codigo:confirma?"ZX_IMPORTACION_GUARDADA":"ZX_CONFIRMACION_DESACTIVADA"}};
 }});
 return {api,calls,original,offline:()=>online=false};
}
test("revisión histórica sin escrituras por defecto",async()=>{const f=fixture();assert.equal((await f.api.sincronizar()).codigo,"ZX_RECUPERACION_REVISADA");assert.deepEqual(f.calls,["revisar"]);});
test("confirmar y cotejar jornada completa sin borrar",async()=>{const f=fixture({habilitar:true});const r=await f.api.sincronizar();assert.equal(r.codigo,"ZX_JORNADA_COTEJADA");assert.equal(r.pendientes,0);assert.equal((await f.api.sincronizar()).codigo,"ZX_HISTORIAL_COINCIDE");assert.deepEqual(f.calls,["revisar","confirmar"]);assert.equal(JSON.stringify({local,vinculaciones}),f.original);});
test("respuesta perdida no duplica",async()=>{const f=fixture({habilitar:true,perdida:true});assert.equal((await f.api.sincronizar()).codigo,"ZX_JORNADA_COTEJADA");assert.equal((await f.api.sincronizar()).codigo,"ZX_HISTORIAL_COINCIDE");assert.deepEqual(f.calls,["revisar","confirmar"]);});
test("condiciones ausentes nunca confirman",async()=>{const f=fixture({habilitar:true,revisionFalla:true});assert.equal((await f.api.sincronizar()).codigo,"ZX_CONDICIONES_NO_VERIFICADAS");assert.deepEqual(f.calls,["revisar"]);});
test("servidor bloqueado no confirma",async()=>{const f=fixture({habilitar:true,confirma:false});assert.equal((await f.api.sincronizar()).codigo,"ZX_CONFIRMACION_DESACTIVADA");assert.deepEqual(f.calls,["revisar","confirmar"]);});
test("sin cobertura no envía",async()=>{const f=fixture({habilitar:true});f.offline();assert.equal((await f.api.sincronizar()).codigo,"ZX_SIN_CONEXION");assert.deepEqual(f.calls,[]);});
