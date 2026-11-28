import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {crearMotorFichajeLocal} from "../../src/core/fichaje_offline_motor.mjs";
import {consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
import {resumenJornadaLocal} from "../../src/core/fichaje_offline_resumen.mjs";
const identidad={usuario_id:"u-ficticio",empresa_id:"e-ficticia"},entrada="2026-11-28T07:00:00Z";
function caso(){
 const snapshot={config_origen:"snapshot_jornada_v1",config_copiada_en:"2026-11-28T06:00:00Z",config_dia_semana:"sabado",config_minutos_dia:420,config_horas_semana:35,config_hora_entrada:"08:00:00",config_hora_salida:"16:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:10,config_es_dia_laborable:true,config_vacaciones_anuales:30,config_asuntos_propios_horas:8,config_precio_extra:18,config_precio_extra_nocturna:20,config_precio_extra_festiva:24,config_pais:"España",config_comunidad:"Madrid",config_provincia:"Madrid",config_localidad:"Madrid",config_convenio:""};
 const laboral={objetivoSeg:25200,objetivoBaseSeg:25200,minutosJustificados:0,tipoAusencia:null,solicitudId:null,observacion:"",bloquearFichaje:false,solicitudes:[],festivo:false,diaEspecial:false,tipoFestivo:null};
 return {identidad,entrada,contexto:{...identidad,fecha:"2026-11-28",zonaHoraria:"Europe/Madrid",comprobado_en:"2026-11-28T06:00:00Z",valido_hasta:"2026-11-28T22:00:00Z",fuentes:{horario:true,festivos:true,ausencias:true,jornadas:true,permisos:true},moduloActivo:true,permisoFichaje:true,sinJornadaRemotaAbierta:true,jornadasCerradas:[],snapshot,laboral}};
}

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
