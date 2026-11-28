// V1004 - Compartir cálculo de historial persistido completo con el servidor.
// V1003 - Conservar microsegundos de PostgreSQL al calcular segundos por tramo.
// V1002 - Compartir cálculo con jornadas iniciadas en el servidor, sin inventar UUID antiguos.
// V1001 - Resumen verificable de una jornada local cerrada.
// Conserva el redondeo por tramo de Fichaje V3168. Sin escrituras ni consultas.
// Para una jornada nueva se exige un objetivo efectivo explícito, incluso si es cero.
import {reconstruirEstado,siguiente} from "./fichaje_offline_estado.mjs";
import {reconstruirContinuacionRemota} from "./fichaje_offline_continuacion.mjs";
export const ZX_VERSION="1004";
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function entero(x){if(typeof x!=="number"||!Number.isSafeInteger(x)||x<0)throw fallo("ZX_OBJETIVO_INVALIDO","Objetivo laboral no verificado");return x;}
function importeValido(x){if(typeof x!=="number"||!Number.isFinite(x)||x<0)throw fallo("ZX_PRECIO_INVALIDO","Tarifa histórica no verificada");return x;}
const minutos=s=>Math.floor(s/60);
// Date.parse solo conserva milisegundos. La base puede tener seis decimales.
// Mantener la precisión original, incluidos desplazamientos de zona horaria.
function microsegundos(v){
 const partes=typeof v==="string"?v.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/):null;
 const ms=partes?Date.parse(v):NaN;
 if(!Number.isSafeInteger(ms))throw fallo("ZX_FECHA_INVALIDA","Fecha de fichaje no válida");
 const resto=(partes[1]||"").padEnd(6,"0").slice(3);
 return BigInt(ms)*1000n+BigInt(resto);
}
export function resumenJornadaLocal(grupo){
 const j=grupo?.jornada,ev=grupo?.eventos;
 if(!j)throw fallo("ZX_JORNADA_INVALIDA","Falta jornada original");
 const estado=reconstruirEstado(ev,j.usuario_id,j.operacion_id);
 if(!estado.cerrada)throw fallo("ZX_JORNADA_ABIERTA","No se puede confirmar el resumen de una jornada abierta");
 return calcularResumen(j,ev);
}
export function resumenContinuacionLocal(grupo,identidad){
 const g=reconstruirContinuacionRemota({base:grupo?.base,identidad,pendientes:grupo?.eventos});
 if(!g.cerrada)throw fallo("ZX_JORNADA_ABIERTA","No se puede confirmar el resumen de una jornada abierta");
 return calcularResumen(g.jornada,[...grupo.base.fichajes,...grupo.eventos]);
}
// Solo datos persistidos, autorizados y leídos dentro de la transacción del servidor.
// No inventar UUID en movimientos históricos que no los tenían.
export function calcularCierreConfirmado(lectura){
 const j=lectura?.jornada,ev=lectura?.fichajes;
 if(!j||typeof j.id!=="string"||j.usuario_id!==lectura.usuario_id||!Array.isArray(ev)||ev.length<2)throw fallo("ZX_HISTORIAL_INVALIDO","Historial persistido incompleto");
 let estado="fuera";const ids=new Set();
 for(const f of ev){
  if(typeof f.id!=="string"||f.jornada_id!==j.id||f.usuario_id!==j.usuario_id||ids.has(f.id)||(ids.size&&estado==="fuera"))throw fallo("ZX_HISTORIAL_INVALIDO","Historial persistido incoherente");
  estado=siguiente(estado,f.tipo);ids.add(f.id);
 }
 if(ev[0].tipo!=="entrada"||ev.at(-1).tipo!=="salida"||estado!=="fuera")throw fallo("ZX_JORNADA_ABIERTA","Falta una salida confirmada");
 const resumen=calcularResumen(j,ev);
 return {resumen,plan:planHorasExtraDesdeResumen(j,resumen,lectura.horasExtra?.[0]||null)};
}
function calcularResumen(j,ev){
 if(microsegundos(j.entrada)!==microsegundos(ev[0].created_at))throw fallo("ZX_CONFLICTO_JORNADA","La hora de entrada no coincide");
 const objetivo=entero(j.segundos_objetivo);
 if((j.es_festivo||j.tipo_festivo)&&objetivo!==0)throw fallo("ZX_OBJETIVO_INVALIDO","Festivo con objetivo distinto de cero");
 const sumas={dentro:0,descanso:0,comida:0};
 const estadoDesde={entrada:"dentro",inicio_descanso:"descanso",fin_descanso:"dentro",inicio_comida:"comida",fin_comida:"dentro"};
 for(let k=1;k<ev.length;k++){
  const prev=ev[k-1],sig=ev[k],delta=microsegundos(sig.created_at)-microsegundos(prev.created_at);
  if(delta<0n)throw fallo("ZX_RELOJ_INVALIDO","Hora anterior al movimiento previo");
  const seg=Number(delta/1000000n);
  sumas[estadoDesde[prev.tipo]]+=seg;
 }
 const trabajado=sumas.dentro,descanso=sumas.descanso,comida=sumas.comida,extra=Math.max(0,trabajado-objetivo),faltan=Math.max(0,objetivo-trabajado);
 return {salida:ev.at(-1).created_at,estado:"cerrada",segundos_trabajados:trabajado,segundos_descanso:descanso,segundos_comida:comida,segundos_objetivo:objetivo,segundos_extra:extra,segundos_faltantes:faltan,minutos_trabajados:minutos(trabajado),minutos_descanso:minutos(descanso),minutos_comida:minutos(comida),minutos_objetivo:minutos(objetivo),minutos_extra:minutos(extra),minutos_faltantes:minutos(faltan),horas_extra:minutos(extra)};
}
// Preparar importes sin modificar registros pagados ni reinterpretar tarifas existentes.
export function planHorasExtraLocal(grupo,existente=null){
 return planHorasExtraDesdeResumen(grupo.jornada,resumenJornadaLocal(grupo),existente);
}
export function planHorasExtraContinuacion(grupo,identidad,existente=null){
 return planHorasExtraDesdeResumen(grupo.base.jornada,resumenContinuacionLocal(grupo,identidad),existente);
}
function planHorasExtraDesdeResumen(j,res,existente){
 const m=res.minutos_extra;
 if(existente&&["pagada","cobrada","cobrada_trabajador"].includes(existente.estado))return {accion:"conservar"};
 if(m===0)return {accion:existente?"eliminar":"ninguna"};
 let precio;
 if(existente&&existente.precio_hora!==null&&existente.precio_hora!==undefined)precio=importeValido(existente.precio_hora);
 else{
  const festiva=j.es_festivo===true&&typeof j.config_precio_extra_festiva==="number"&&j.config_precio_extra_festiva>0;
  precio=importeValido(festiva?j.config_precio_extra_festiva:j.config_precio_extra);
 }
 return {accion:existente?"actualizar":"crear",datos:{minutos:m,horas_decimal:Number((m/60).toFixed(4)),precio_hora:precio,importe:Number(((m*precio)/60).toFixed(2)),tipo:j.es_festivo?"festivo":"normal",observacion:j.observacion_laboral||""}};
}
