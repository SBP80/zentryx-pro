// V1002 - Compartir transiciones con jornadas iniciadas en servidor.
// V1001 - Validación pura de movimientos locales. No guarda ni envía registros.
// Conserva las transiciones de ejecutarMotorJornada y opcionesPermitidas (Fichaje V3168).
export const ZX_VERSION="1002";
const transiciones=Object.freeze({
 fuera:Object.freeze({entrada:"dentro"}),
 dentro:Object.freeze({inicio_descanso:"descanso",inicio_comida:"comida",salida:"fuera"}),
 descanso:Object.freeze({fin_descanso:"dentro"}),
 comida:Object.freeze({fin_comida:"dentro"})
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function error(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function id(x){if(typeof x!=="string"||!uuid.test(x))throw error("ZX_OPERACION_INVALIDA","Identificador no válido");return x.toLowerCase();}
function hora(x){const t=typeof x==="string"?Date.parse(x):NaN;if(!Number.isFinite(t))throw error("ZX_FECHA_INVALIDA","Fecha no válida");return t;}
function usuario(x){if(typeof x!=="string"||!x.trim())throw error("ZX_USUARIO_INVALIDO","Usuario no válido");return x;}
export function siguiente(estado,tipo){
 if(!Object.hasOwn(transiciones,estado)||!Object.hasOwn(transiciones[estado],tipo))throw error("ZX_TRANSICION_INVALIDA","Movimiento no permitido en el estado actual");
 return transiciones[estado][tipo];
}
// Reconstruir desde registros confirmados del dispositivo, nunca desde un valor visual.
export function reconstruirEstado(eventos,usuarioActual,jornadaOperacion){
 const u=usuario(usuarioActual),j=id(jornadaOperacion);
 if(!Array.isArray(eventos))throw error("ZX_HISTORIAL_INVALIDO","Historial no disponible");
 const ids=new Set();let estado="fuera",anterior=-Infinity,cerrada=false;
 for(const evento of eventos){
  if(!evento||evento.usuario_id!==u||id(evento.jornada_operacion_id)!==j)throw error("ZX_CONFLICTO_IDENTIDAD","Registro de otra jornada o usuario");
  const op=id(evento.operacion_id),t=hora(evento.created_at);
  if(ids.has(op)||t<anterior||cerrada)throw error("ZX_HISTORIAL_INVALIDO","Historial incoherente");
  estado=siguiente(estado,evento.tipo);ids.add(op);anterior=t;cerrada=evento.tipo==="salida";
 }
 return {estado,cerrada,ultimo:anterior===-Infinity?null:anterior};
}
// Preparar un movimiento para que el llamador lo guarde de forma atómica en la cola común.
// La entrada requiere comprobaciones laborales explícitas, no el objetivo de 480 min por defecto.
export function prepararMovimiento({eventos,usuarioActual,jornadaOperacion,accion,entradaAutorizada=false}){
 const u=usuario(usuarioActual),j=id(jornadaOperacion);
 const estado=reconstruirEstado(eventos,u,j);
 const op=id(accion?.operacion_id),t=hora(accion?.created_at);
 if(accion.usuario_id!==u||id(accion.jornada_operacion_id)!==j)throw error("ZX_CONFLICTO_IDENTIDAD","Movimiento de otra jornada o usuario");
 const existente=eventos.find(e=>id(e.operacion_id)===op);
 if(existente){
  if(existente.tipo!==accion.tipo||hora(existente.created_at)!==t)throw error("ZX_CONFLICTO_OPERACION","Operación repetida con datos distintos");
  return {evento:existente,estado:estado.estado,cerrada:estado.cerrada,repetido:true};
 }
 if(estado.cerrada)throw error("ZX_JORNADA_CERRADA","La jornada está cerrada");
 if(estado.ultimo!==null&&t<estado.ultimo)throw error("ZX_RELOJ_INVALIDO","La hora es anterior al último movimiento");
 const destino=siguiente(estado.estado,accion.tipo);
 if(accion.tipo==="entrada"&&entradaAutorizada!==true)throw error("ZX_ENTRADA_NO_VERIFICADA","Falta comprobar horario y condiciones laborales");
 return {evento:{operacion_id:op,jornada_operacion_id:j,usuario_id:u,tipo:accion.tipo,created_at:accion.created_at},estado:destino,cerrada:destino==="fuera",repetido:false};
}
