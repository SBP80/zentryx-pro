// V1001 - Punto común del motor offline para la futura interfaz.
// Candidato sin activar en la aplicación habitual. No obtiene permisos del navegador
// como autorización del servidor: el proveedor debe verificar todas las fuentes.
import {crearMotorFichajeLocal,datosVehiculo,datosGeo} from "./fichaje_offline_motor.mjs";
import {consultarJornadasLocales} from "./fichaje_offline_cola.mjs";
import {consultarContinuacionLocal,guardarContinuacionLocal} from "./fichaje_continuacion_cola.mjs";
import {reconstruirContinuacionRemota} from "./fichaje_offline_continuacion.mjs";
import {sincronizarCierreLocal} from "./fichaje_offline_cierre.mjs";
import {sincronizarCierreContinuacion} from "./fichaje_continuacion_cierre.mjs";
export const ZX_VERSION="1001";
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,codigo,msg){if(!ok)throw fallo(codigo,msg);}
const texto=x=>typeof x==="string"&&x.trim()!=="";
const ms=x=>typeof x==="string"?Date.parse(x):NaN;
const acciones={fuera:["entrada"],dentro:["inicio_descanso","inicio_comida","salida"],descanso:["fin_descanso"],comida:["fin_comida"]};
function fechaLocal(t,zona){
 try{
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:zona,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));
  return p.year+"-"+p.month+"-"+p.day;
 }catch(_){return null;}
}
export function crearControladorFichajeOffline({backend,leerSesion,validarSesion,puedeFichar,leerContexto,ahora=()=>new Date().toISOString(),generarId,hayConexion,transporte,zonaHoraria}){
 exigir(typeof leerContexto==="function"&&typeof hayConexion==="function","ZX_MOTOR_INVALIDO","Proveedor de Fichaje no configurado");
 const local=crearMotorFichajeLocal({backend,leerSesion,validarSesion,puedeFichar,ahora,generarId});
 let ocupado=false;
 function sesion(){
  const s=leerSesion();
  exigir(validarSesion()===true&&puedeFichar()===true&&texto(s?.id)&&texto(s?.empresa_id)&&texto(s?.session_id),"ZX_SESION_INVALIDA","Sesión o permiso de Fichaje no válido");
  return {usuario_id:s.id,empresa_id:s.empresa_id,marca:s.session_id,usuario:s.usuario||"",nombre:s.nombre||""};
 }
 function vigente(s){
  const a=sesion();
  exigir(a.usuario_id===s.usuario_id&&a.empresa_id===s.empresa_id&&a.marca===s.marca,"ZX_SESION_CAMBIADA","Cambió la sesión");
  return {usuario_id:a.usuario_id,empresa_id:a.empresa_id};
 }
 function pendientes(s){
  const grupos=consultarJornadasLocales(backend,s),mixta=consultarContinuacionLocal(backend,s),abiertas=grupos.filter(g=>!g.estado.cerrada);
  exigir(abiertas.length<=1&&!(mixta&&grupos.length),"ZX_COLA_CONFLICTO","Jornadas pendientes incompatibles");
  return {grupos,mixta,abierta:abiertas[0],total:grupos.reduce((n,g)=>n+g.eventos.length,0)+(mixta?.pendientes||0)};
 }
 function contexto(s){
  const c=leerContexto({usuario_id:s.usuario_id,empresa_id:s.empresa_id});
  vigente(s);
  exigir(!(c?.base&&c?.contexto),"ZX_CONTEXTO_CONFLICTO","Estado de jornada contradictorio");
  return c||{};
 }
 function contextoVigente(c,s,t){
  const desde=ms(c?.comprobado_en),hasta=ms(c?.valido_hasta);
  return c?.usuario_id===s.usuario_id&&c.empresa_id===s.empresa_id&&c.moduloActivo===true&&c.permisoFichaje===true&&Number.isFinite(t)&&desde<=t&&t<hasta;
 }
 function vista(s,p,c){
  const t=ms(ahora());
  let estado="desconocido",origen=null,jornada=null;
  if(p.mixta){
   estado=p.mixta.estado;origen="continuacion";jornada=p.mixta.jornada;
  }else if(p.abierta){
   estado=p.abierta.estado.estado;origen="local";jornada=p.abierta.jornada;
  }else if(c?.base&&contextoVigente(c.base,s,t)&&!p.grupos.length){
   // No recuperar una base que el dispositivo ya confirmó.
   const confirmada=backend.queue.getStrict().some(r=>r?.action==="fichaje_continuacion_v1"&&r.status==="synced"&&r.user_id===s.usuario_id&&r.empresa_id===s.empresa_id&&r.data?.evento?.jornada_id===String(c.base.jornada?.id));
   if(!confirmada){
    const g=reconstruirContinuacionRemota({base:c.base,identidad:s});
    estado=g.estado;origen="remota";jornada=g.jornada;
   }
  }else if(c?.contexto&&contextoVigente(c.contexto,s,t)&&c.contexto.fuentes?.jornadas===true&&c.contexto.sinJornadaRemotaAbierta===true&&fechaLocal(t,c.contexto.zonaHoraria)===c.contexto.fecha){
   estado="fuera";origen=p.grupos.length?"local":null;
  }
  const bloqueado=!!p.mixta?.cerrada;
  return {estado,origen,jornada,pendientes:p.total,acciones:bloqueado?[]:[...(acciones[estado]||[])],requiereActualizar:estado==="desconocido"||bloqueado};
 }
 function consultar(){
  const s=sesion(),p=pendientes(s);
  const c=p.mixta||p.abierta?{}:contexto(s);
  return vista(s,p,c);
 }
 function registrar({tipo,confirmarContinuacion=false,vehiculo=null,geo=null,dispositivo=""}){
  exigir(!ocupado,"ZX_FICHAJE_EN_CURSO","Hay otra operación en curso");ocupado=true;
  try{
   const s=sesion(),p=pendientes(s),c=p.mixta||p.abierta?{}:contexto(s);
   const v=vista(s,p,c);exigir(v.acciones.includes(tipo),"ZX_TRANSICION_INVALIDA","Movimiento no permitido o estado no verificado");
   const id=vigente(s);
   if(p.mixta||v.origen==="remota"){
    const base=p.mixta?.base||c.base,j=base.jornada,datosV=datosVehiculo(vehiculo),ubicacion=datosGeo(geo);
    const entrada=base.fichajes[0],vehiculoJornada=j.vehiculo_id||entrada.vehiculo_id||null;
    exigir(tipo==="salida"?datosV.vehiculo_id===null||datosV.vehiculo_id===vehiculoJornada:datosV.vehiculo_id===null,"ZX_VEHICULO_CONFLICTO","El vehículo no corresponde a la jornada");
    const accion={...id,operacion_id:generarId(),jornada_id:j.id,tipo,created_at:ahora(),usuario:s.usuario,nombre:s.nombre,...datosV,...ubicacion,dispositivo:String(dispositivo||"")};
    vigente(s);
    return guardarContinuacionLocal(backend,{identidad:id,accion,base:p.mixta?null:base});
   }
   return local.registrar({tipo,contexto:c.contexto||null,confirmarContinuacion,vehiculo,geo,dispositivo});
  }finally{ocupado=false;}
 }
 async function sincronizar(){
  exigir(!ocupado,"ZX_FICHAJE_EN_CURSO","Hay otra operación en curso");ocupado=true;
  try{
   const s=sesion(),p=pendientes(s);
   exigir(hayConexion()===true,"ZX_SIN_CONEXION","Sin conexión");
   const opciones={transporte,obtenerIdentidad:()=>vigente(s),hayConexion,zonaHoraria};
   if(p.mixta){
    if(!p.mixta.cerrada)return {ok:false,confirmados:0,motivo:"jornada_abierta"};
    return await sincronizarCierreContinuacion(backend,opciones);
   }
   let confirmados=0;
   // Una sola confirmación por grupo, respetando el orden cronológico existente.
   for(const g of p.grupos){
    vigente(s);
    if(!g.estado.cerrada)return {ok:false,confirmados,motivo:"jornada_abierta"};
    const r=await sincronizarCierreLocal(backend,opciones);
    exigir(r.ok&&r.confirmados===g.eventos.length,"ZX_CIERRE_NO_CONFIRMADO","No se confirmó el grupo completo");
    confirmados+=r.confirmados;
   }
   return {ok:true,confirmados};
  }finally{ocupado=false;}
 }
 return Object.freeze({consultar,registrar,sincronizar});
}
