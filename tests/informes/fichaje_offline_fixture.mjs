// Datos y transporte ficticios compartidos por Node y navegadores. No hay acceso real.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {crearMotorFichajeLocal} from "../../src/core/fichaje_offline_motor.mjs";
import {sincronizarCierreLocal} from "../../src/core/fichaje_offline_cierre.mjs";
export const identidad={usuario_id:"u-ficticio",empresa_id:"e-ficticia"},entrada="2026-11-28T07:00:00Z";
export function caso(){
 const snapshot={config_origen:"snapshot_jornada_v1",config_copiada_en:"2026-11-28T06:00:00Z",config_dia_semana:"sabado",config_minutos_dia:420,config_horas_semana:35,config_hora_entrada:"08:00:00",config_hora_salida:"16:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:10,config_es_dia_laborable:true,config_vacaciones_anuales:30,config_asuntos_propios_horas:8,config_precio_extra:18,config_precio_extra_nocturna:20,config_precio_extra_festiva:24,config_pais:"España",config_comunidad:"Madrid",config_provincia:"Madrid",config_localidad:"Madrid",config_convenio:""};
 const laboral={objetivoSeg:25200,objetivoBaseSeg:25200,minutosJustificados:0,tipoAusencia:null,solicitudId:null,observacion:"",bloquearFichaje:false,solicitudes:[],festivo:false,diaEspecial:false,tipoFestivo:null};
 return {identidad,entrada,contexto:{...identidad,fecha:"2026-11-28",zonaHoraria:"Europe/Madrid",comprobado_en:"2026-11-28T06:00:00Z",valido_hasta:"2026-11-28T22:00:00Z",fuentes:{horario:true,festivos:true,ausencias:true,jornadas:true,permisos:true},moduloActivo:true,permisoFichaje:true,sinJornadaRemotaAbierta:true,jornadasCerradas:[],snapshot,laboral}};
}


// Recorrido completo del motor y cierre reales del candidato. Transporte ficticio,
// separado de la cola y persistente entre reinicios. No utiliza datos ni red reales.
export function servidorFicticio(){
 const jornadas=new Map(),fichajes=new Map(),extras=new Map(),agenda=new Map(),estado={online:true,perderMovimiento:null,perderCierre:false},escrituras=[];
 const copia=x=>JSON.parse(JSON.stringify(x));
 function leer(id,u){
  const j=[...jornadas.values()].find(x=>x.id===id&&x.usuario_id===u);
  if(!j)throw Error("Jornada ficticia no encontrada");
  return copia({jornada:j,fichajes:[...fichajes.values()].filter(x=>x.jornada_id===id),horasExtra:extras.has(id)?[extras.get(id)]:[],agenda:agenda.has(id)?[agenda.get(id)]:[]});
 }
 const transporte={
  async buscarJornada(op,u){const j=jornadas.get(op);return j&&j.usuario_id===u?copia(j):null;},
  async insertarJornada(p){
   if(jornadas.has(p.operacion_id)||[...jornadas.values()].some(j=>j.usuario_id===p.usuario_id&&j.fecha===p.fecha&&j.estado==="abierta"))throw Error("unique");
   const j={...copia(p),id:String(jornadas.size+1)};jornadas.set(p.operacion_id,j);escrituras.push(["jornada",p.operacion_id]);return copia(j);
  },
  async buscarFichaje(op,u){const f=fichajes.get(op);return f&&f.usuario_id===u?copia(f):null;},
  async insertarFichaje(p){
   if(fichajes.has(p.operacion_id))throw Error("unique");
   const j=[...jornadas.values()].find(j=>j.id===p.jornada_id&&j.usuario_id===p.usuario_id);
   if(!j||j.estado!=="abierta")throw Error("Jornada ficticia no abierta");
   const f={...copia(p),id:String(fichajes.size+1)};fichajes.set(p.operacion_id,f);escrituras.push(["fichaje",p.operacion_id]);
   if(estado.perderMovimiento===p.tipo){estado.online=false;estado.perderMovimiento=null;throw Error("respuesta perdida");}
   return copia(f);
  },
  async leerCierre(id,u){return leer(id,u);},
  async aplicarCierre(p){
   assert.deepEqual(leer(p.jornada_id,p.identidad.usuario_id),p.esperado);
   Object.assign(jornadas.get(p.operacion_id),copia(p.resumen));
   const h=p.horasExtra;
   if(h.accion==="crear"){assert.ok(!extras.has(p.jornada_id));extras.set(p.jornada_id,{id:"extra-"+p.jornada_id,...copia(h.datos)});}
   if(h.accion==="actualizar")Object.assign(extras.get(p.jornada_id),copia(h.datos));
   if(h.accion==="eliminar")extras.delete(p.jornada_id);
   if(p.agenda){assert.ok(!agenda.has(p.jornada_id));agenda.set(p.jornada_id,{id:"agenda-"+p.jornada_id,...copia(p.agenda)});}
   if(estado.perderCierre){estado.perderCierre=false;estado.online=false;throw Error("respuesta de cierre perdida");}
  }
 };
 const cerrar=e=>sincronizarCierreLocal(e.b,{transporte,obtenerIdentidad:()=>e.estado.valida&&e.estado.permiso?{usuario_id:e.estado.sesion.id,empresa_id:e.estado.sesion.empresa_id}:null,hayConexion:()=>estado.online,zonaHoraria:"Europe/Madrid"});
 return {jornadas,fichajes,extras,agenda,estado,escrituras,cerrar,transporte};
}

const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),fix=readFileSync(new URL("../../src/core/backend_queue_fix.js",import.meta.url),"utf8"),Q="zentryx_backend_queue";
export function entorno(almacen=new Map(),contador={n:0}){
 const estado={sesion:{id:identidad.usuario_id,empresa_id:identidad.empresa_id,session_id:"prueba",usuario:"ficticio",nombre:"Prueba"},valida:true,permiso:true,hora:entrada,fallo:false};
 const localStorage={getItem:k=>almacen.has(k)?almacen.get(k):null,setItem(k,v){if(k===Q&&estado.fallo)throw Error("cuota");almacen.set(k,v);},removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX_sessionValid:()=>estado.valida,ZENTRYX_readSession:()=>estado.sesion,ZENTRYX:{usuarioActual:()=>estado.sesion},addEventListener(){},dispatchEvent(){}};
 const ctx={window,localStorage,navigator:{onLine:false},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){},Date,Math,document:{addEventListener(){}}};
 runInNewContext(src,ctx);runInNewContext(fix,ctx);const b=window.ZENTRYX_BACKEND;
 const motor=crearMotorFichajeLocal({backend:b,leerSesion:()=>estado.sesion,validarSesion:()=>estado.valida,puedeFichar:()=>estado.permiso,ahora:()=>estado.hora,generarId:()=>"00000000-0000-4000-8000-"+String(++contador.n).padStart(12,"0")});
 const registrar=(tipo,h,extra={})=>{estado.hora="2026-11-28T"+h+"Z";return motor.registrar({tipo,...extra});};
 return {b,motor,estado,almacen,contador,registrar};
}

export function jornadaCompleta(e,vehiculoId="veh1"){
 e.registrar("entrada","07:00:00",{contexto:caso().contexto,vehiculo:{id:vehiculoId,matricula:"TEST",km:100},geo:{lat:40,lng:-3,direccion:null}});
 for(const [tipo,h] of [["inicio_descanso","09:00:00"],["fin_descanso","09:15:00"],["inicio_comida","13:00:00"],["fin_comida","14:00:00"]])e.registrar(tipo,h);
 e.registrar("salida","16:15:00",{vehiculo:{id:vehiculoId,matricula:"TEST",km:142}});
}
