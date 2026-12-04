import test from "node:test";
import assert from "node:assert/strict";
import {crearAdaptadorHistorial} from "../../pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const hora="2026-12-04T07:00:01.000Z";
const ses={entorno:"pruebas",propietario:id(90),generacion:"1",vigente:true};
const jornada={id:id(1),fecha:"2026-12-03",festivo:false,eventos:[{id:id(2),tipo:"entrada",fecha:"2026-12-03T07:00:00.123000Z"},{id:id(3),tipo:"salida",fecha:"2026-12-03T17:00:00.456000Z"}]};
function fixture(extra={}){
 let s={...ses},calls=0,r={version:1,entorno:"pruebas",propietario:ses.propietario,empresa_id:"allcalor-pruebas",usuario_id:id(91),leida_en:"2026-12-04T07:00:00.715310+00:00",cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[jornada],...extra};
 const a=crearAdaptadorHistorial({sesion:()=>s,ahora:()=>hora,rpc:async(n,b,g)=>{calls++;assert.equal(n,"zx_historial_movimientos_pruebas_v1");assert.deepEqual(b,{});assert.equal(g,s.generacion);return r;}});
 return {a,setSes:x=>{s=x;},setR:x=>{r={...r,...x};},calls:()=>calls};
}
test("contrato SQL con microsegundos y offset",async()=>{const f=fixture();assert.equal(f.a.cuenta(),null);const r=await f.a.cargar();assert.deepEqual(r.jornadas,[jornada]);assert.deepEqual(f.a.cuenta(),{entorno:"pruebas",propietario:id(90),generacion:"1",usuario_id:id(91),empresa_id:"allcalor-pruebas"});assert.deepEqual(await f.a.leerServidor(f.a.cuenta()),r);assert.equal(f.calls(),2);});
for(const [nombre,extra] of [["otra cuenta",{propietario:id(92)}],["produccion",{entorno:"produccion"}],["lectura parcial",{cobertura_completa:false}],["escritura no esperada",{escritura_permitida:true}],["otra jornada abierta",{otras_jornadas_abiertas:true}]])test(nombre,async()=>{const f=fixture(extra);await assert.rejects(f.a.cargar(),{codigo:"ZX_LECTURA_NO_VERIFICADA"});assert.equal(f.a.cuenta(),null);});
test("hora caducada",async()=>{const f=fixture({leida_en:"2026-12-04T06:59:00Z"});await assert.rejects(f.a.cargar(),{codigo:"ZX_LECTURA_CADUCADA"});});
test("historial contradictorio",async()=>{const f=fixture({jornadas:[{...jornada,eventos:jornada.eventos.slice(1)}]});await assert.rejects(f.a.cargar(),{codigo:"ZX_HISTORIAL_NO_VERIFICADO"});});
test("sesion caducada sin lectura",async()=>{const f=fixture();await f.a.cargar();f.setSes({...ses,vigente:false});assert.equal(f.a.cuenta(),null);await assert.rejects(f.a.cargar(),{codigo:"ZX_SESION_INVALIDA"});assert.equal(f.calls(),1);});
test("cambio de sesion descarta lectura anterior",async()=>{const f=fixture();const p=f.a.cargar();f.setSes({...ses,generacion:"2"});await assert.rejects(p,{codigo:"ZX_SESION_MODIFICADA"});assert.equal(f.a.cuenta(),null);});
test("solicitud ajena no consulta",async()=>{const f=fixture();await f.a.cargar();await assert.rejects(f.a.leerServidor({...f.a.cuenta(),usuario_id:id(99)}),{codigo:"ZX_SESION_MODIFICADA"});assert.equal(f.calls(),1);});
test("cambio de vinculo de usuario en misma sesion",async()=>{const f=fixture();await f.a.cargar();f.setR({usuario_id:id(99)});await assert.rejects(f.a.cargar(),{codigo:"ZX_IDENTIDAD_MODIFICADA"});assert.equal(f.a.cuenta(),null);await assert.rejects(f.a.cargar(),{codigo:"ZX_IDENTIDAD_MODIFICADA"});assert.equal(f.calls(),2);f.setSes({...ses,generacion:"2"});await f.a.cargar();assert.equal(f.a.cuenta().usuario_id,id(99));});
test("llamadas simultaneas comparten lectura",async()=>{const f=fixture();const a=f.a.cargar(),b=f.a.cargar();assert.equal(a,b);await Promise.all([a,b]);assert.equal(f.calls(),1);});
