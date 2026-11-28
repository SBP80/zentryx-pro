// V1002 - Compartir validación de GPS y vehículo; comprobar continuaciones confirmadas.
// V1001 - Candidato aislado de motor local: condiciones verificadas + cola común.
// No se carga en app.html. No abre conexiones ni cambia la asignación de vehículos.
// Solo admite jornadas iniciadas por este motor. No sustituye aún al motor habitual.
import {prepararCondicionesEntrada} from "./fichaje_offline_laboral.mjs";
import {guardarMovimientoLocal,consultarJornadasLocales} from "./fichaje_offline_cola.mjs";
import {resumenJornadaLocal} from "./fichaje_offline_resumen.mjs";
export const ZX_VERSION="1002";
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,codigo,msg){if(!ok)throw fallo(codigo,msg);}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function op(x){exigir(typeof x==="string"&&uuid.test(x),"ZX_OPERACION_INVALIDA","Identificador de operación no válido");return x.toLowerCase();}
const texto=x=>typeof x==="string"&&x.trim()!=="";
const ms=x=>typeof x==="string"?Date.parse(x):NaN;
export function datosVehiculo(v){
 if(v===null)return {vehiculo_id:null,vehiculo_matricula:null,km_vehiculo:null};
 exigir(v&&texto(v.id)&&typeof v.matricula==="string"&&(v.km===null||(typeof v.km==="number"&&Number.isFinite(v.km)&&v.km>=0)),"ZX_VEHICULO_INVALIDO","Datos de vehículo no verificables");
 return {vehiculo_id:v.id,vehiculo_matricula:v.matricula,km_vehiculo:v.km};
}
export function datosGeo(g){
 if(g===null)return {lat:null,lng:null,direccion:null};
 exigir(g&&typeof g.lat==="number"&&Number.isFinite(g.lat)&&Math.abs(g.lat)<=90&&typeof g.lng==="number"&&Number.isFinite(g.lng)&&Math.abs(g.lng)<=180&&(g.direccion===null||typeof g.direccion==="string"),"ZX_GEO_INVALIDA","Ubicación no válida");
 return {lat:g.lat,lng:g.lng,direccion:g.direccion};
}
export function crearMotorFichajeLocal({backend,leerSesion,validarSesion,puedeFichar,ahora=()=>new Date().toISOString(),generarId}){
 exigir(backend&&typeof leerSesion==="function"&&typeof validarSesion==="function"&&typeof puedeFichar==="function"&&typeof ahora==="function"&&typeof generarId==="function","ZX_MOTOR_INVALIDO","Motor local sin configurar");
 let ocupado=false;
 function sesion(){
  const s=leerSesion();
  exigir(validarSesion()===true&&texto(s?.id)&&texto(s?.empresa_id)&&puedeFichar()===true,"ZX_SESION_INVALIDA","Sesión o permiso de Fichaje no válido");
  return {id:s.id,empresa_id:s.empresa_id,usuario:s.usuario||"",nombre:s.nombre||"",marca:String(s.session_id||"")};
 }
 function identidad(s){return {usuario_id:s.id,empresa_id:s.empresa_id};}
 function vigente(s){const a=sesion();exigir(a.id===s.id&&a.empresa_id===s.empresa_id&&a.marca===s.marca,"ZX_SESION_CAMBIADA","Cambió la sesión");}
 function estado(){
  const s=sesion(),grupos=consultarJornadasLocales(backend,identidad(s));
  const abiertas=grupos.filter(g=>!g.estado.cerrada);
  exigir(abiertas.length<=1,"ZX_COLA_CONFLICTO","Varias jornadas locales abiertas");
  return {estado:abiertas[0]?.estado.estado||"fuera",jornada:abiertas[0]?.jornada||null,pendientes:grupos.reduce((n,g)=>n+g.eventos.length,0)};
 }
 function registrar({tipo,contexto=null,confirmarContinuacion=false,vehiculo=null,geo=null,dispositivo=""}){
  exigir(!ocupado,"ZX_FICHAJE_EN_CURSO","Hay otro movimiento en curso");ocupado=true;
  try{
   const s=sesion(),i=identidad(s),instante=ahora();
   exigir(Number.isFinite(ms(instante)),"ZX_FECHA_INVALIDA","Hora del dispositivo no válida");
   const grupos=consultarJornadasLocales(backend,i),abiertas=grupos.filter(g=>!g.estado.cerrada);
   exigir(abiertas.length<=1,"ZX_COLA_CONFLICTO","Varias jornadas locales abiertas");
   const g=abiertas[0],v=datosVehiculo(vehiculo),ubicacion=datosGeo(geo);
   let j,datos=null;
   if(tipo==="entrada"){
    exigir(!g,"ZX_JORNADA_ABIERTA","Ya existe una jornada local abierta");
    // Una jornada confirmada después de obtener el contexto exige volver a leer
    // el servidor: no perder su tiempo ordinario al reutilizar condiciones antiguas.
    const remotas=contexto?.jornadasCerradas;
    const confirmadas=backend.queue.getStrict().filter(r=>r?.action==="fichaje_local_v1"&&r.status==="synced"&&r.user_id===i.usuario_id&&r.empresa_id===i.empresa_id&&r.data?.jornada?.fecha===contexto?.fecha);
    for(const r of confirmadas)exigir(Array.isArray(remotas)&&remotas.some(x=>x.operacion_id===r.data.jornada.operacion_id),"ZX_CONTEXTO_DESACTUALIZADO","Actualiza las jornadas confirmadas antes de iniciar otra");
    const mixtas=backend.queue.getStrict().filter(r=>r?.action==="fichaje_continuacion_v1"&&r.status==="synced"&&r.user_id===i.usuario_id&&r.empresa_id===i.empresa_id&&r.data?.base?.jornada?.fecha===contexto?.fecha);
    for(const r of mixtas)exigir(Array.isArray(remotas)&&remotas.some(x=>String(x.id)===String(r.data.base.jornada.id)&&x.usuario_id===i.usuario_id&&x.estado==="cerrada"),"ZX_CONTEXTO_DESACTUALIZADO","Actualiza las jornadas anteriores antes de iniciar otra");
    const anteriores=grupos.filter(x=>x.jornada.fecha===contexto?.fecha).map(x=>({...x.jornada,...resumenJornadaLocal(x)}));
    const laboral=prepararCondicionesEntrada({contexto,identidad:i,entrada:instante,jornadasLocales:anteriores,confirmarContinuacion});
    j=op(generarId());
    datos={...laboral.condiciones,operacion_id:j,usuario_id:s.id,usuario:s.usuario,nombre:s.nombre,fecha:laboral.fecha,entrada:instante,created_at:instante,estado:"abierta",
     segundos_objetivo:laboral.objetivoSeg,minutos_objetivo:laboral.objetivoMin,segundos_faltantes:laboral.objetivoSeg,minutos_faltantes:laboral.objetivoMin,segundos_trabajados:0,segundos_descanso:0,segundos_comida:0,segundos_extra:0,minutos_trabajados:0,minutos_descanso:0,minutos_comida:0,minutos_extra:0,horas_extra:0,
     vehiculo_id:v.vehiculo_id,vehiculo_matricula:v.vehiculo_matricula,km_entrada:v.km_vehiculo,km_salida:null};
   }else{
    exigir(g,"ZX_JORNADA_PENDIENTE","No existe una jornada iniciada localmente");
    j=g.jornada.operacion_id;
    if(tipo==="salida"){
     exigir(v.vehiculo_id===null||v.vehiculo_id===g.jornada.vehiculo_id,"ZX_VEHICULO_CONFLICTO","El vehículo no corresponde a la jornada");
    }else exigir(v.vehiculo_id===null,"ZX_VEHICULO_CONFLICTO","No se cambia el vehículo durante una pausa");
   }
   const accion={operacion_id:op(generarId()),jornada_operacion_id:j,usuario_id:s.id,usuario:s.usuario,nombre:s.nombre,tipo,created_at:instante,...ubicacion,...v,dispositivo:String(dispositivo||"")};
   vigente(s);
   return guardarMovimientoLocal(backend,{identidad:i,accion,jornada:datos,entradaAutorizada:tipo==="entrada",sinJornadaRemotaVerificada:tipo==="entrada"});
  }finally{ocupado=false;}
 }
 return Object.freeze({estado,registrar});
}
