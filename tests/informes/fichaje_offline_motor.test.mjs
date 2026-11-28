import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {crearMotorFichajeLocal} from "../../src/core/fichaje_offline_motor.mjs";
import {consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
import {resumenJornadaLocal} from "../../src/core/fichaje_offline_resumen.mjs";
import {identidad,entrada,caso,servidorFicticio} from "./fichaje_offline_fixture.mjs";
const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),fix=readFileSync(new URL("../../src/core/backend_queue_fix.js",import.meta.url),"utf8"),Q="zentryx_backend_queue";
function entorno(almacen=new Map(),contador={n:0}){
 const estado={sesion:{id:identidad.usuario_id,empresa_id:identidad.empresa_id,session_id:"prueba",usuario:"ficticio",nombre:"Prueba"},valida:true,permiso:true,hora:entrada,fallo:false};
 const localStorage={getItem:k=>almacen.has(k)?almacen.get(k):null,setItem(k,v){if(k===Q&&estado.fallo)throw Error("cuota");almacen.set(k,v);},removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX:{usuarioActual:()=>estado.sesion},addEventListener(){},dispatchEvent(){}};
 const ctx={window,localStorage,navigator:{onLine:false},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){},Date,Math,document:{addEventListener(){}}};
 runInNewContext(src,ctx);runInNewContext(fix,ctx);const b=window.ZENTRYX_BACKEND;
 const motor=crearMotorFichajeLocal({backend:b,leerSesion:()=>estado.sesion,validarSesion:()=>estado.valida,puedeFichar:()=>estado.permiso,ahora:()=>estado.hora,generarId:()=>"00000000-0000-4000-8000-"+String(++contador.n).padStart(12,"0")});
 const registrar=(tipo,h,extra={})=>{estado.hora="2026-11-28T"+h+"Z";return motor.registrar({tipo,...extra});};
 return {b,motor,estado,almacen,contador,registrar};
}
test("entrada calcula objetivo real y guarda jornada con hora de pulsación",()=>{
 const e=entorno();const r=e.registrar("entrada","07:00:00",{contexto:caso().contexto});assert.equal(r.estado,"dentro");
 const g=consultarJornadasLocales(e.b,identidad)[0];assert.equal(g.jornada.segundos_objetivo,25200);assert.equal(g.jornada.config_precio_extra,18);assert.equal(g.eventos[0].created_at,entrada);
});
test("jornada completa tras reconstrucción del motor y reparador real",()=>{
 let e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto});
 for(const [tipo,h,estado] of [["inicio_descanso","09:00:00","descanso"],["fin_descanso","09:15:00","dentro"],["inicio_comida","13:00:00","comida"],["fin_comida","14:00:00","dentro"],["salida","16:15:00","fuera"]]){
  e=entorno(e.almacen,e.contador);assert.equal(e.registrar(tipo,h).estado,estado);
 }
 const g=consultarJornadasLocales(e.b,identidad)[0],r=resumenJornadaLocal(g);assert.equal(r.minutos_trabajados,480);assert.equal(r.minutos_extra,60);assert.equal(e.motor.estado().pendientes,6);
});
test("falta contexto o permiso no escribe",()=>{
 const e=entorno();assert.throws(()=>e.registrar("entrada","07:00:00"),{codigo:"ZX_LABORAL_NO_VERIFICADO"});e.estado.permiso=false;
 assert.throws(()=>e.registrar("entrada","07:00:00",{contexto:caso().contexto}),{codigo:"ZX_SESION_INVALIDA"});assert.equal(e.b.queue.pending().length,0);
});
test("sesión caducada durante jornada conserva registros sin añadir otros",()=>{
 const e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto});e.estado.valida=false;
 assert.throws(()=>e.registrar("salida","16:00:00"),{codigo:"ZX_SESION_INVALIDA"});assert.equal(e.b.queue.pending().length,1);
});
test("continuación local conserva objetivo pendiente de jornada anterior",()=>{
 const e=entorno();const contexto=caso().contexto;e.registrar("entrada","07:00:00",{contexto});e.registrar("salida","11:00:00");
 assert.throws(()=>e.registrar("entrada","12:00:00",{contexto}),{codigo:"ZX_CONFIRMAR_CONTINUACION"});
 e.registrar("entrada","12:00:00",{contexto,confirmarContinuacion:true});const g=consultarJornadasLocales(e.b,identidad);assert.equal(g[1].jornada.segundos_objetivo,10800);
});
test("no reutiliza contexto que omite jornada local ya confirmada",()=>{
 const e=entorno(),contexto=caso().contexto;e.registrar("entrada","07:00:00",{contexto});e.registrar("salida","11:00:00");
 const g=consultarJornadasLocales(e.b,identidad)[0];e.b.queue.confirmarFichajeGrupo({...identidad,jornada_operacion_id:g.jornada.operacion_id,datos:g.datos,recibos:g.eventos.map((x,k)=>({operacion_id:x.operacion_id,id:String(k+1)}))});
 assert.throws(()=>e.registrar("entrada","12:00:00",{contexto,confirmarContinuacion:true}),{codigo:"ZX_CONTEXTO_DESACTUALIZADO"});
});
test("GPS no disponible no inventa coordenadas; vehículo histórico se conserva",()=>{
 const e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto,vehiculo:{id:"veh1",matricula:"TEST",km:100}});
 e.registrar("salida","16:00:00",{vehiculo:{id:"veh1",matricula:"TEST",km:120}});
 const g=consultarJornadasLocales(e.b,identidad)[0];assert.equal(g.jornada.km_entrada,100);assert.equal(g.datos[1].detalles.km_vehiculo,120);assert.equal(g.datos[0].detalles.lat,null);
});
test("vehículo distinto o ubicación inválida no modifica cola",()=>{
 const e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto,vehiculo:{id:"veh1",matricula:"TEST",km:100}});
 assert.throws(()=>e.registrar("salida","16:00:00",{vehiculo:{id:"veh2",matricula:"OTRO",km:200}}),{codigo:"ZX_VEHICULO_CONFLICTO"});
 assert.throws(()=>e.registrar("salida","16:00:00",{geo:{lat:100,lng:0,direccion:null}}),{codigo:"ZX_GEO_INVALIDA"});assert.equal(e.b.queue.pending().length,1);
});
test("cuota agotada no declara una entrada guardada",()=>{
 const e=entorno();e.estado.fallo=true;assert.throws(()=>e.registrar("entrada","07:00:00",{contexto:caso().contexto}),{codigo:"ZX_QUEUE_STORAGE"});assert.equal(e.motor.estado().estado,"fuera");
});
test("cambio de usuario no muestra ni modifica registros ajenos",()=>{
 const e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto});e.estado.sesion={...e.estado.sesion,id:"otro"};
 assert.equal(e.motor.estado().pendientes,0);assert.throws(()=>e.registrar("salida","16:00:00"),{codigo:"ZX_JORNADA_PENDIENTE"});assert.equal(e.b.queue.pending().length,1);
});

function jornadaCompleta(e){
 e.registrar("entrada","07:00:00",{contexto:caso().contexto,vehiculo:{id:"veh1",matricula:"TEST",km:100},geo:{lat:40,lng:-3,direccion:null}});
 for(const [tipo,h] of [["inicio_descanso","09:00:00"],["fin_descanso","09:15:00"],["inicio_comida","13:00:00"],["fin_comida","14:00:00"]])e.registrar(tipo,h);
 e.registrar("salida","16:15:00",{vehiculo:{id:"veh1",matricula:"TEST",km:142}});
}
test("recorrido completo motor a cierre: recuperación de conexión, recarga y datos históricos",async()=>{
 let e=entorno();jornadaCompleta(e);const remoto=servidorFicticio(),original=consultarJornadasLocales(e.b,identidad)[0];
 remoto.estado.online=false;await assert.rejects(remoto.cerrar(e));assert.equal(remoto.escrituras.length,0);
 e=entorno(e.almacen,e.contador);remoto.estado.online=true;
 const r=await remoto.cerrar(e);assert.equal(r.confirmados,6);assert.equal(e.motor.estado().pendientes,0);
 const j=remoto.jornadas.get(original.jornada.operacion_id);
 assert.equal(j.segundos_trabajados,28800);assert.equal(j.segundos_objetivo,25200);assert.equal(j.minutos_extra,60);assert.equal(j.km_entrada,100);assert.equal(j.km_salida,142);assert.equal(j.config_precio_extra,18);
 assert.equal(remoto.extras.get(j.id).importe,18);assert.equal(remoto.agenda.get(j.id).hora_inicio,"08:00:00");
 for(const v of original.eventos)assert.equal(remoto.fichajes.get(v.operacion_id).created_at,v.created_at);
 assert.equal(remoto.fichajes.get(original.eventos[0].operacion_id).lat,40);
});
test("respuesta perdida de movimiento y cierre con dos reinicios no duplica ni pierde datos",async()=>{
 let e=entorno();jornadaCompleta(e);const remoto=servidorFicticio(),antes=e.almacen.get(Q);
 remoto.estado.perderMovimiento="inicio_comida";await assert.rejects(remoto.cerrar(e));assert.equal(remoto.fichajes.size,4);assert.equal(e.almacen.get(Q),antes);
 e=entorno(e.almacen,e.contador);remoto.estado.online=true;remoto.estado.perderCierre=true;
 await assert.rejects(remoto.cerrar(e),/respuesta de cierre perdida/);assert.equal(remoto.fichajes.size,6);assert.equal(remoto.extras.size,1);assert.equal(e.almacen.get(Q),antes);
 e=entorno(e.almacen,e.contador);remoto.estado.online=true;
 assert.equal((await remoto.cerrar(e)).confirmados,6);assert.equal(remoto.jornadas.size,1);assert.equal(remoto.fichajes.size,6);assert.equal(remoto.escrituras.length,7);assert.equal(remoto.extras.size,1);assert.equal(remoto.agenda.size,1);assert.equal(e.motor.estado().pendientes,0);
});
test("dos jornadas cerradas se sincronizan en orden sin duplicar objetivo ordinario",async()=>{
 const e=entorno(),contexto=caso().contexto,remoto=servidorFicticio();
 e.registrar("entrada","07:00:00",{contexto});e.registrar("salida","11:00:00");
 e.registrar("entrada","12:00:00",{contexto,confirmarContinuacion:true});e.registrar("salida","16:00:00");
 assert.equal((await remoto.cerrar(e)).confirmados,2);assert.equal(e.motor.estado().pendientes,2);assert.equal(remoto.jornadas.size,1);
 assert.equal((await remoto.cerrar(e)).confirmados,2);assert.equal(e.motor.estado().pendientes,0);
 const [a,b]=[...remoto.jornadas.values()];assert.equal(a.segundos_objetivo,25200);assert.equal(b.segundos_objetivo,10800);assert.equal(a.minutos_extra,0);assert.equal(b.minutos_extra,60);assert.equal(remoto.extras.size,1);assert.equal(remoto.extras.get(b.id).importe,18);
});
