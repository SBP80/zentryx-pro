// V1005 - Comprobar Agenda persistida antes de recuperar un cierre ya realizado.
// V1004 - Compartir preparación y comprobación de cierre con continuaciones.
// V1003 - Verificar también los datos históricos de vehículo y kilometraje.
// V1002 - Campos reales de Agenda y estado pendiente de Horas extra; zona horaria explícita.
// V1001 - Verificación del cierre antes de confirmar el lote local.
// Candidato aislado. El transporte debe aplicar el cierre con comparación de estado
// y transacción en servidor, respetar autorización y devolver lecturas reales.
// No incluye adaptador de Supabase ni activa sincronización automática.
import {consultarJornadasLocales} from "./fichaje_offline_cola.mjs";
import {enviarFichajesLocales} from "./fichaje_offline_envio.mjs";
import {resumenJornadaLocal,planHorasExtraLocal} from "./fichaje_offline_resumen.mjs";
export const ZX_VERSION="1005";
const activos=new WeakSet();
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,msg){if(!ok)throw fallo("ZX_CIERRE_NO_CONFIRMADO",msg);}
function mismo(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function instante(a,b){return typeof a==="string"&&typeof b==="string"&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);}
function id(a,b){return a!==null&&a!==undefined&&b!==null&&b!==undefined&&String(a)===String(b);}
function dato(a,b){return b===null?a===null:(typeof b==="number"?typeof a==="number"&&a===b:a===b);}
export function fechasAgenda(g,res,zona){
 exigir(typeof zona==="string"&&zona.trim()!=="","Falta zona horaria verificada");
 let formato;
 try{formato=new Intl.DateTimeFormat("en-GB",{timeZone:zona,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});}
 catch(e){throw fallo("ZX_CIERRE_NO_CONFIRMADO","Zona horaria no válida");}
 const convertir=iso=>{
  const p=Object.fromEntries(formato.formatToParts(new Date(iso)).map(x=>[x.type,x.value]));
  return {fecha:p.year+"-"+p.month+"-"+p.day,hora:p.hour+":"+p.minute+":"+p.second};
 };
 const ini=convertir(g.jornada.entrada),fin=convertir(res.salida);
 exigir(ini.fecha===g.jornada.fecha,"La fecha laboral no coincide con la zona horaria");
 return {fecha_inicio:ini.fecha,fecha_fin:fin.fecha,hora_inicio:ini.hora,hora_fin:fin.hora};
}
export function agendaReal(g,res,r,fechas){
 return {tipo:"horas_extra",titulo:"Trabajo extraordinario - "+(g.jornada.nombre||g.jornada.usuario||g.jornada.usuario_id),descripcion:"Jornada cerrada con "+res.minutos_extra+" minutos de horas extra.",...fechas,origen:"fichaje_extra",origen_id:r.jornada_id,usuario_id:g.jornada.usuario_id,usuario:g.jornada.usuario||"",estado:"activo"};
}
export function resumenVehiculo(g){
 const entrada=g.datos.find(d=>d.evento.tipo==="entrada"&&(d.detalles.vehiculo_id||d.detalles.vehiculo_matricula))?.detalles;
 const salida=g.datos.find(d=>d.evento.tipo==="salida"&&(d.detalles.vehiculo_id||d.detalles.vehiculo_matricula))?.detalles;
 const j=g.jornada;
 const datos={vehiculo_id:entrada?.vehiculo_id||j.vehiculo_id||null,vehiculo_matricula:entrada?.vehiculo_matricula||j.vehiculo_matricula||null,km_entrada:entrada?.km_vehiculo??j.km_entrada??null,km_salida:salida?.km_vehiculo??j.km_salida??null};
 exigir(!entrada?.vehiculo_id||!j.vehiculo_id||entrada.vehiculo_id===j.vehiculo_id,"Vehículo de entrada distinto de la jornada");
 exigir(!salida?.vehiculo_id||salida.vehiculo_id===datos.vehiculo_id,"Vehículo de salida distinto de la jornada");
 exigir(!salida?.vehiculo_matricula||!datos.vehiculo_matricula||salida.vehiculo_matricula===datos.vehiculo_matricula,"Matrícula de salida distinta de la jornada");
 for(const k of ["km_entrada","km_salida"])exigir(datos[k]===null||typeof datos[k]==="number"&&Number.isFinite(datos[k])&&datos[k]>=0,"Kilometraje no válido");
 return datos;
}
function verificarMovimientos(lectura,g,r){
 const j=lectura?.jornada;
 exigir(j&&id(j.id,r.jornada_id)&&j.operacion_id===g.jornada.operacion_id&&j.usuario_id===g.jornada.usuario_id&&j.fecha===g.jornada.fecha&&instante(j.entrada,g.jornada.entrada),"Jornada remota distinta");
 const originales=["segundos_objetivo","es_festivo","tipo_festivo","solicitud_id","tipo_ausencia","minutos_justificados","observacion_laboral",...Object.keys(g.jornada).filter(k=>k.startsWith("config_"))];
 for(const k of originales)if(Object.hasOwn(g.jornada,k)){
  const esperado=g.jornada[k];exigir(k==="config_copiada_en"&&esperado!==null?instante(j[k],esperado):dato(j[k],esperado),"Cambió la configuración laboral: "+k);
 }
 const fs=lectura.fichajes;
 exigir(Array.isArray(fs)&&fs.length===g.datos.length&&r.registros.length===g.datos.length,"Número de fichajes no confirmado");
 const vistos=new Set();
 for(let k=0;k<g.datos.length;k++){
  const d=g.datos[k],ev=d.evento,rec=r.registros[k],f=fs.find(x=>x.operacion_id===ev.operacion_id);
  exigir(f&&!vistos.has(String(f.id))&&rec.operacion_id===ev.operacion_id&&id(f.id,rec.id)&&id(f.jornada_id,r.jornada_id)&&f.usuario_id===j.usuario_id&&f.tipo===ev.tipo&&instante(f.created_at,ev.created_at),"Movimiento remoto distinto");
  vistos.add(String(f.id));
  for(const [campo,v] of Object.entries(d.detalles))exigir(dato(f[campo],v),"Dato de fichaje distinto: "+campo);
 }
 verificarVinculosCierre(lectura,j.usuario_id,r.jornada_id);
}
export function verificarVinculosCierre(lectura,usuario,jornada_id){
 exigir(Array.isArray(lectura.horasExtra)&&lectura.horasExtra.length<=1,"Horas extra ambiguas");
 exigir(Array.isArray(lectura.agenda)&&lectura.agenda.length<=1,"Agenda de horas extra ambigua");
 for(const h of lectura.horasExtra)exigir(id(h.jornada_id,jornada_id)&&h.usuario_id===usuario,"Horas extra de otra jornada");
 for(const a of lectura.agenda)exigir(a.origen==="fichaje_extra"&&id(a.origen_id,jornada_id)&&a.usuario_id===usuario,"Agenda de otra jornada");
}
export function verificarResumen(lectura,res,plan,antes,agendaEsperada){
 for(const [k,v] of Object.entries(res))exigir(k==="salida"?instante(lectura.jornada[k],v):dato(lectura.jornada[k],v),"Resumen sin confirmar: "+k);
 const extra=lectura.horasExtra[0],anterior=antes.horasExtra[0];
 if(plan.accion==="conservar")exigir(mismo(extra,anterior),"Registro pagado modificado");
 else if(["ninguna","eliminar"].includes(plan.accion))exigir(!extra,"Horas extra no retiradas");
 else{
  exigir(extra,"Horas extra no confirmadas");
  for(const [k,v] of Object.entries(plan.datos))exigir(dato(extra[k],v),"Horas extra sin confirmar: "+k);
  if(plan.accion==="actualizar")exigir(id(extra.id,anterior.id)&&extra.estado===anterior.estado,"Registro de horas extra sustituido");
  if(plan.accion==="crear")exigir(extra.estado==="pendiente","Estado inicial de horas extra incorrecto");
 }
 if(antes.agenda.length)exigir(mismo(lectura.agenda,antes.agenda),"Evento anterior modificado");
 else if(res.minutos_extra>0){
  const a=lectura.agenda[0];
  exigir(a&&agendaEsperada,"Evento de agenda sin confirmar");
  for(const [k,v] of Object.entries(agendaEsperada))exigir(dato(a[k],v),"Dato de Agenda sin confirmar: "+k);
 }else exigir(!lectura.agenda.length,"Evento de agenda no previsto");
}
export async function sincronizarCierreLocal(backend,{transporte,obtenerIdentidad,hayConexion,zonaHoraria}){
 if(activos.has(backend))throw fallo("ZX_ENVIO_EN_CURSO","Ya hay un cierre en curso");
 activos.add(backend);
 try{
  const s=obtenerIdentidad();
  const comprobar=()=>{
   const actual=obtenerIdentidad();
   exigir(s?.usuario_id&&s?.empresa_id&&actual?.usuario_id===s.usuario_id&&actual?.empresa_id===s.empresa_id,"Cambió la sesión");
   exigir(hayConexion()===true,"Sin conexión");
  };
  comprobar();
  const g=consultarJornadasLocales(backend,s)[0];
  if(!g)return {ok:true,confirmados:0};
  if(!g.estado.cerrada)return {ok:false,confirmados:0,motivo:"jornada_abierta"};
  const res={...resumenJornadaLocal(g),...resumenVehiculo(g)},fechas=fechasAgenda(g,res,zonaHoraria);
  exigir(typeof backend.queue.confirmarFichajeGrupo==="function"&&typeof transporte?.leerCierre==="function"&&typeof transporte?.aplicarCierre==="function","Transporte de cierre incompleto");
  const envio=await enviarFichajesLocales(backend,{transporte,obtenerIdentidad,hayConexion});
  const r=envio.recibos[0];exigir(r?.completo&&r.cerrada&&r.operacion_id===g.jornada.operacion_id,"Envío incompleto");
  const sinCambios=()=>{comprobar();const actual=consultarJornadasLocales(backend,s)[0];exigir(actual&&mismo(actual.datos,g.datos),"Cambió la jornada local durante el cierre");};
  sinCambios();
  const antes=await transporte.leerCierre(r.jornada_id,s.usuario_id);sinCambios();
  verificarMovimientos(antes,g,r);
  const plan=planHorasExtraLocal(g,antes.horasExtra[0]||null);
  if(plan.accion==="crear")Object.assign(plan.datos,{usuario_id:s.usuario_id,usuario:g.jornada.usuario||"",nombre:g.jornada.nombre||"",jornada_id:r.jornada_id,fecha:g.jornada.fecha,estado:"pendiente"});
  const agenda=res.minutos_extra>0&&!antes.agenda.length?agendaReal(g,res,r,fechas):null;
  // Tras una respuesta perdida no aceptar una Agenda alterada solo porque
  // coincide con la lectura inmediatamente anterior. Conservar la cola.
  if(antes.jornada.estado==="cerrada"&&res.minutos_extra>0){
   const esperado=agendaReal(g,res,r,fechas),actual=antes.agenda[0];
   exigir(actual&&Object.entries(esperado).every(([k,v])=>dato(actual[k],v)),"Agenda recuperada distinta del cierre esperado");
  }
  // El servidor debe comprobar el estado esperado dentro de la transacción.
  // Una respuesta perdida se recupera mediante un nuevo envío y lecturas verificadas.
  await transporte.aplicarCierre({identidad:{...s},jornada_id:r.jornada_id,operacion_id:r.operacion_id,esperado:antes,resumen:res,horasExtra:plan,agenda});
  sinCambios();
  const despues=await transporte.leerCierre(r.jornada_id,s.usuario_id);sinCambios();
  verificarMovimientos(despues,g,r);verificarResumen(despues,res,plan,antes,agenda);
  const confirmados=backend.queue.confirmarFichajeGrupo({...s,jornada_operacion_id:r.operacion_id,datos:g.datos,recibos:r.registros});
  return {ok:true,confirmados,jornada_id:r.jornada_id};
 }finally{activos.delete(backend);}
}
