// ZX cierre candidato V1001. Función pura de servidor, no guarda ni autoriza movimientos.
// Solo jornada ordinaria o festiva sin ausencia, con configuración laboral guardada.
// Las discrepancias con el motor principal se bloquean; no se corrigen datos históricos.
import {siguiente,instanteFichaje} from "../../pruebas/fichaje-local/original-v1001/estado.mjs";
import {fechaLocal} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
export const ZX_VERSION="1001";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const entero=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const tarifa=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100000;
const error=c=>Object.assign(Error(c),{codigo:c});
export function calcularCierre({jornada:j,eventos,extraExistente=null}){
 if(j?.estado!=="abierta"||j.config_origen!=="snapshot_jornada_v1"||typeof j.es_festivo!=="boolean"||
    j.tipo_ausencia!=null||j.solicitud_id!=null||j.minutos_justificados!==0||
    !entero(j.segundos_objetivo,86400)||!entero(j.config_minutos_dia,1440)||
    !tarifa(j.config_precio_extra)||!tarifa(j.config_precio_extra_festiva)||!uuid.test(j.operacion_id||""))throw error("ZX_CONDICIONES_NO_VERIFICADAS");
 if(j.es_festivo&&j.segundos_objetivo!==0||!j.es_festivo&&j.tipo_festivo)throw error("ZX_OBJETIVO_CONTRADICTORIO");
 // El motor principal recupera config_minutos_dia cuando el objetivo efectivo es 0.
 // Bloquear hasta resolver esa discrepancia para las jornadas adicionales.
 if(!j.es_festivo&&j.segundos_objetivo===0&&j.config_minutos_dia>0)throw error("ZX_OBJETIVO_CERO_REQUIERE_REVISION");
 if(j.segundos_objetivo>j.config_minutos_dia*60)throw error("ZX_OBJETIVO_CONTRADICTORIO");
 // Un registro existente requiere cotejo histórico y de pago; nunca se sustituye aquí.
 if(extraExistente!==null)throw error("ZX_EXTRA_EXISTENTE_REQUIERE_REVISION");
 if(!Array.isArray(eventos)||eventos.length<2||eventos.length>100)throw error("ZX_HISTORIAL_INVALIDO");
 let estado="fuera",anterior=null,trabajo=0,descanso=0,comida=0;const ids=new Set([j.operacion_id]);
 for(const [i,e] of eventos.entries()){
  if(!e||!uuid.test(e.operacion_id||"")||ids.has(e.operacion_id)||e.jornada_operacion_id!==j.operacion_id||e.usuario_id!==j.usuario_id||e.empresa_id!==j.empresa_id)throw error("ZX_HISTORIAL_INVALIDO");
  const t=instanteFichaje(e.created_at);
  if(t.micro%1000n!==0n)throw error("ZX_PRECISION_REQUIERE_REVISION");
  if(fechaLocal(e.created_at)!==j.fecha||i===0&&(e.tipo!=="entrada"||t.micro!==instanteFichaje(j.entrada).micro)||i>0&&estado==="fuera"||anterior!==null&&t.micro<=anterior)throw error("ZX_HISTORIAL_INVALIDO");
  if(anterior!==null){const seg=Number((t.micro-anterior)/1000000n);if(estado==="dentro")trabajo+=seg;else if(estado==="descanso")descanso+=seg;else if(estado==="comida")comida+=seg;}
  estado=siguiente(estado,e.tipo);anterior=t.micro;ids.add(e.operacion_id);
 }
 if(estado!=="fuera"||eventos.at(-1).tipo!=="salida"||j.salida!=null)throw error("ZX_CIERRE_INCOMPLETO");
 const obj=j.segundos_objetivo,ext=Math.max(0,trabajo-obj),falta=Math.max(0,obj-trabajo),mins=Math.floor(ext/60);
 const precio=j.es_festivo&&j.config_precio_extra_festiva>0?j.config_precio_extra_festiva:j.config_precio_extra;
 const datos={estado:"cerrada",salida:eventos.at(-1).created_at,segundos_trabajados:trabajo,segundos_descanso:descanso,segundos_comida:comida,segundos_objetivo:obj,segundos_extra:ext,segundos_faltantes:falta,minutos_trabajados:Math.floor(trabajo/60),minutos_descanso:Math.floor(descanso/60),minutos_comida:Math.floor(comida/60),minutos_objetivo:Math.floor(obj/60),minutos_extra:mins,minutos_faltantes:Math.floor(falta/60),horas_extra:mins};
 const extra=mins>0?{tipo:j.es_festivo?"festivo":"normal",minutos:mins,horas_decimal:Number((mins/60).toFixed(4)),precio_hora:precio,importe:Number((mins*precio/60).toFixed(2))}:null;
 return {version:ZX_VERSION,datos,extra,ordinario_seg:Math.min(trabajo,obj),escritura_permitida:false};
}
