// V1002 - Verificar datos de Agenda en recuperaciones y capturar identidad por valor.
// V1001 - Cierre verificado de jornadas iniciadas con conexión.
// No crea jornada ni entrada. No se carga todavía en la aplicación.
// El transporte debe aplicar comparación y cierre atómicos en servidor autorizado.
import {consultarContinuacionLocal} from "./fichaje_continuacion_cola.mjs";
import {enviarContinuacionLocal,reconciliarContinuacion} from "./fichaje_continuacion_envio.mjs";
import {resumenContinuacionLocal,planHorasExtraContinuacion} from "./fichaje_offline_resumen.mjs";
import {fechasAgenda,agendaReal,resumenVehiculo,verificarResumen,verificarVinculosCierre} from "./fichaje_offline_cierre.mjs";
export const ZX_VERSION="1002";
const activos=new WeakSet();
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,msg){if(!ok)throw fallo("ZX_CIERRE_NO_CONFIRMADO",msg);}
function canon(x){if(Array.isArray(x))return x.map(canon);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])]));return x;}
const igual=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
function grupoVehiculo(g){
 return {jornada:g.base.jornada,datos:[...g.base.fichajes,...g.eventos].map(e=>({evento:e,detalles:e}))};
}
function comprobarHistorial(g,s,lectura,res,cerrada){
 exigir(lectura?.jornada&&lectura.jornada.estado===(cerrada?"cerrada":"abierta"),"Estado remoto inesperado");
 const j={...lectura.jornada};
 // Solo al verificar un cierre completo, retirar de la comparación los campos
 // derivados que han sido comprobados aparte. Todos los demás deben coincidir.
 if(cerrada)for(const k of Object.keys(res)){
  if(Object.hasOwn(g.base.jornada,k))j[k]=g.base.jornada[k];else delete j[k];
 }
 const r=reconciliarContinuacion({continuacion:g,identidad:s,lectura:{...lectura,jornada:j}});
 exigir(r.restantes===0,"No están confirmados todos los movimientos");
 verificarVinculosCierre(lectura,s.usuario_id,g.jornada.id);
 return r.recibos;
}
function prepararPlan(g,s,res,fechas,lectura){
 const plan=planHorasExtraContinuacion(g,s,lectura.horasExtra[0]||null);
 if(plan.accion==="crear")Object.assign(plan.datos,{usuario_id:s.usuario_id,usuario:g.jornada.usuario||"",nombre:g.jornada.nombre||"",jornada_id:g.jornada.id,fecha:g.jornada.fecha,estado:"pendiente"});
 const agenda=res.minutos_extra>0&&!lectura.agenda.length?agendaReal(g,res,{jornada_id:g.jornada.id},fechas):null;
 return {plan,agenda};
}
export async function sincronizarCierreContinuacion(backend,{transporte,obtenerIdentidad,hayConexion,zonaHoraria}){
 if(activos.has(backend))throw fallo("ZX_ENVIO_EN_CURSO","Ya hay un cierre en curso");
 activos.add(backend);
 try{
  const s={...obtenerIdentidad()},comprobar=()=>{
   const a=obtenerIdentidad();
   exigir(s?.usuario_id&&s?.empresa_id&&a?.usuario_id===s.usuario_id&&a?.empresa_id===s.empresa_id,"Cambió la sesión");
   exigir(hayConexion()===true,"Sin conexión");
  };
  comprobar();
  const g=consultarContinuacionLocal(backend,s);
  if(!g)return {ok:true,confirmados:0};
  if(!g.cerrada)return {ok:false,confirmados:0,motivo:"jornada_abierta"};
  exigir(typeof backend.queue.confirmarContinuacionGrupo==="function"&&typeof transporte?.leerCierreContinuacion==="function"&&typeof transporte?.aplicarCierreContinuacion==="function","Transporte de cierre incompleto");
  const res={...resumenContinuacionLocal(g,s),...resumenVehiculo(grupoVehiculo(g))},fechas=fechasAgenda(g,res,zonaHoraria);
  const sinCambios=()=>{comprobar();exigir(igual(consultarContinuacionLocal(backend,s)?.datos,g.datos),"Cambió la continuación local");};
  const leer=async()=>{sinCambios();const l=await transporte.leerCierreContinuacion(g.jornada.id,s.usuario_id);sinCambios();return l;};
  let antes=await leer(),recibos,recuperado=false;
  if(antes?.jornada?.estado==="cerrada"){
   // Respuesta perdida: no volver a escribir. Aceptar solo historial completo
   // con los UUID propios, resumen exacto y los registros finales presentes.
   recibos=comprobarHistorial(g,s,antes,res,true);
   const {plan,agenda}=prepararPlan(g,s,res,fechas,antes);
   verificarResumen(antes,res,plan,antes,agenda);
   // No aceptar una Agenda alterada solo porque coincide consigo misma.
   // Ante registros históricos distintos se conserva la cola para revisión.
   if(res.minutos_extra>0){
    const esperado=agendaReal(g,res,{jornada_id:g.jornada.id},fechas),actual=antes.agenda[0];
    exigir(actual&&Object.entries(esperado).every(([k,v])=>actual[k]===v),"Agenda recuperada distinta del cierre esperado");
   }
   recuperado=true;
  }else{
   const envio=await enviarContinuacionLocal(backend,{transporte,obtenerIdentidad,hayConexion});
   exigir(envio.ok&&envio.cerradaLocal&&envio.jornada_id===g.jornada.id,"Envío incompleto");
   antes=await leer();recibos=comprobarHistorial(g,s,antes,res,false);
   exigir(igual(recibos,envio.recibos),"Cambió la identidad de los movimientos enviados");
   const {plan,agenda}=prepararPlan(g,s,res,fechas,antes);
   sinCambios();
   await transporte.aplicarCierreContinuacion({identidad:{...s},jornada_id:g.jornada.id,esperado:antes,resumen:res,horasExtra:plan,agenda});
   const despues=await leer(),r=comprobarHistorial(g,s,despues,res,true);
   exigir(igual(r,recibos),"Cambió la identidad de los movimientos");
   verificarResumen(despues,res,plan,antes,agenda);
  }
  sinCambios();
  const confirmados=backend.queue.confirmarContinuacionGrupo({...s,jornada_id:g.jornada.id,datos:g.datos,recibos});
  return {ok:true,confirmados,jornada_id:g.jornada.id,recuperado};
 }finally{activos.delete(backend);}
}
