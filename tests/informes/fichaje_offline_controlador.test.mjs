import test from "node:test";
import assert from "node:assert/strict";
import {entorno,caso,identidad,servidorFicticio} from "./fichaje_offline_fixture.mjs";
import {crearControladorFichajeOffline} from "../../src/core/fichaje_offline_controlador.mjs";
import {consultarContinuacionLocal} from "../../src/core/fichaje_continuacion_cola.mjs";
import {consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
const J="9007199254740993",h=t=>"2026-11-28T"+t+"Z";
function base(){
 return {...identidad,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:h("09:10:00"),valido_hasta:h("10:00:00"),jornada:{id:J,usuario_id:identidad.usuario_id,fecha:"2026-11-28",entrada:h("07:00:00"),estado:"abierta",segundos_objetivo:25200,config_precio_extra:18},fichajes:[{id:"1",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"entrada",created_at:h("07:00:00")},{id:"2",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"inicio_descanso",created_at:h("09:00:00")}]};
}
function armar(e=entorno(),datos={contexto:caso().contexto},remoto=servidorFicticio()){
 const estado={datos,online:true};
 const c=crearControladorFichajeOffline({backend:e.b,leerSesion:()=>e.estado.sesion,validarSesion:()=>e.estado.valida,puedeFichar:()=>e.estado.permiso,leerContexto:()=>estado.datos,ahora:()=>e.estado.hora,generarId:()=>"00000000-0000-4000-8000-"+String(++e.contador.n).padStart(12,"0"),hayConexion:()=>estado.online,transporte:remoto.transporte,zonaHoraria:"Europe/Madrid"});
 const registrar=(tipo,hora,extra={})=>{e.estado.hora=h(hora);return c.registrar({tipo,...extra});};
 return {e,c,estado,remoto,registrar};
}
test("sin fuente verificada no muestra fuera ni permite entrada",()=>{
 const a=armar(entorno(),null);assert.equal(a.c.consultar().estado,"desconocido");assert.deepEqual(a.c.consultar().acciones,[]);assert.throws(()=>a.registrar("entrada","07:00:00"),{codigo:"ZX_TRANSICION_INVALIDA"});
});
test("misma pantalla para entrada y pausas locales con contexto inicial",()=>{
 const a=armar();assert.deepEqual(a.c.consultar().acciones,["entrada"]);
 a.registrar("entrada","07:00:00");a.estado.datos=null;assert.deepEqual(a.c.consultar().acciones,["inicio_descanso","inicio_comida","salida"]);
 a.registrar("inicio_comida","12:00:00");assert.deepEqual(a.c.consultar().acciones,["fin_comida"]);
 a.registrar("fin_comida","13:00:00");a.registrar("salida","16:00:00");
 assert.equal(consultarJornadasLocales(a.e.b,identidad)[0].estado.cerrada,true);assert.equal(a.c.consultar().pendientes,4);
});
test("recupera jornada remota en descanso y continúa tras reinicios",()=>{
 let a=armar(entorno(),{base:base()});a.e.estado.hora=h("09:15:00");
 assert.deepEqual(a.c.consultar().acciones,["fin_descanso"]);a.registrar("fin_descanso","09:15:00");
 a=armar(entorno(a.e.almacen,a.e.contador),null);assert.equal(a.c.consultar().estado,"dentro");
 a.registrar("inicio_comida","13:00:00");a.registrar("fin_comida","14:00:00");a.registrar("salida","16:15:00");
 assert.equal(a.c.consultar().estado,"fuera");assert.deepEqual(a.c.consultar().acciones,[]);assert.equal(consultarContinuacionLocal(a.e.b,identidad).pendientes,4);
});
test("contexto remoto caducado o ajeno no permite movimiento",()=>{
 const b=base(),a=armar(entorno(),{base:b});a.e.estado.hora=h("10:00:00");assert.equal(a.c.consultar().estado,"desconocido");
 b.empresa_id="otra";a.e.estado.hora=h("09:15:00");assert.equal(a.c.consultar().estado,"desconocido");
});
test("sincronización de jornada abierta no la da por finalizada",async()=>{
 const a=armar();a.registrar("entrada","07:00:00");const r=await a.c.sincronizar();assert.equal(r.motivo,"jornada_abierta");assert.equal(a.remoto.jornadas.size,0);assert.equal(a.c.consultar().pendientes,1);
});
test("sincroniza dos jornadas locales cerradas en orden",async()=>{
 const a=armar();a.registrar("entrada","07:00:00");a.registrar("salida","11:00:00");
 a.registrar("entrada","12:00:00",{confirmarContinuacion:true});a.registrar("salida","16:00:00");
 assert.equal((await a.c.sincronizar()).confirmados,4);assert.equal(a.remoto.jornadas.size,2);assert.equal(a.c.consultar().pendientes,0);
});
test("no cambia de trabajador ni permite sesión incompleta",()=>{
 const a=armar();a.registrar("entrada","07:00:00");a.e.estado.sesion.session_id="";
 assert.throws(()=>a.c.consultar(),{codigo:"ZX_SESION_INVALIDA"});assert.equal(a.e.b.queue.pending().length,1);
});
test("bloquea movimientos mientras una sincronización está en curso",async()=>{
 const a=armar();a.registrar("entrada","07:00:00");a.registrar("salida","16:00:00");let liberar;const espera=new Promise(r=>liberar=r);
 const original=a.remoto.transporte.buscarJornada;a.remoto.transporte.buscarJornada=async(...args)=>{await espera;return original(...args);};
 const p=a.c.sincronizar();assert.throws(()=>a.registrar("entrada","17:00:00",{confirmarContinuacion:true}),{codigo:"ZX_FICHAJE_EN_CURSO"});liberar();assert.equal((await p).confirmados,2);
});
test("no confunde dos contextos simultáneos",()=>{
 const a=armar(entorno(),{base:base(),contexto:caso().contexto});
 assert.throws(()=>a.c.consultar(),{codigo:"ZX_CONTEXTO_CONFLICTO"});
});
test("sin conexión conserva las operaciones sin intentar envío",async()=>{
 const a=armar();a.registrar("entrada","07:00:00");a.registrar("salida","16:00:00");a.estado.online=false;
 await assert.rejects(a.c.sincronizar(),{codigo:"ZX_SIN_CONEXION"});assert.equal(a.e.b.queue.pending().length,2);
});
