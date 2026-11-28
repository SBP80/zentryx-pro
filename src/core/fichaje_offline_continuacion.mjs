// V1002 - Aplicar el mismo validador temporal exacto de las jornadas nuevas.
// V1001 - Continuación de una jornada previamente iniciada en servidor.
// Validación pura: no crea una entrada, no escribe la cola ni accede a Supabase.
// El proveedor debe entregar una lectura completa, autorizada y canónica.
// Las marcas locales de verificación no constituyen autorización del servidor.
import {siguiente,instanteFichaje} from "./fichaje_offline_estado.mjs";
export const ZX_VERSION="1002";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,codigo,msg){if(!ok)throw fallo(codigo,msg);}
const texto=v=>typeof v==="string"&&v.trim()!=="";
function identificador(v){
 exigir(typeof v==="string"||typeof v==="number"&&Number.isSafeInteger(v),"ZX_ID_INVALIDO","Identificador remoto no exacto");
 const s=String(v);
 exigir(/^[1-9][0-9]*$/.test(s)&&BigInt(s)<=9223372036854775807n,"ZX_ID_INVALIDO","Identificador remoto no válido");
 return s;
}
function operacion(v){exigir(typeof v==="string"&&UUID.test(v),"ZX_OPERACION_INVALIDA","Operación local no válida");return v.toLowerCase();}
function tiempo(v){return instanteFichaje(v).micro;}
function identidad(i){exigir(texto(i?.usuario_id)&&texto(i?.empresa_id),"ZX_SESION_INVALIDA","Identidad no válida");return {usuario_id:i.usuario_id,empresa_id:i.empresa_id};}
function canon(v){
 if(Array.isArray(v))return v.map(canon);
 if(v!==null&&typeof v==="object")return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])]));
 return v;
}
const iguales=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
function fila(f,j,u){
 exigir(f&&f.usuario_id===u&&identificador(f.jornada_id)===j,"ZX_CONFLICTO_IDENTIDAD","Fichaje remoto de otra jornada o trabajador");
 tiempo(f.created_at);
 // Mantener identificadores antiguos y precisión original del servidor.
 const id=identificador(f.id);
 const op=f.operacion_id==null?null:operacion(f.operacion_id);
 return {...JSON.parse(JSON.stringify(f)),id,jornada_id:j,operacion_id:op};
}
function leerBase(base,ident){
 const i=identidad(ident);
 exigir(base?.usuario_id===i.usuario_id&&base.empresa_id===i.empresa_id&&base.completo===true&&base.moduloActivo===true&&base.permisoFichaje===true,"ZX_BASE_NO_VERIFICADA","Historial remoto no verificado");
 const j=base.jornada;
 exigir(j&&j.usuario_id===i.usuario_id&&j.estado==="abierta"&&/^\d{4}-\d{2}-\d{2}$/.test(j.fecha)&&Number.isSafeInteger(j.segundos_objetivo)&&j.segundos_objetivo>=0,"ZX_BASE_NO_VERIFICADA","Jornada remota no verificable");
 tiempo(j.fecha+"T00:00:00Z");
 const jid=identificador(j.id),inicio=tiempo(j.entrada),comprobado=tiempo(base.comprobado_en),hasta=tiempo(base.valido_hasta);
 exigir(inicio<=comprobado&&hasta>comprobado&&Array.isArray(base.fichajes)&&base.fichajes.length>0,"ZX_BASE_NO_VERIFICADA","Historial remoto incompleto");
 const filas=base.fichajes.map(f=>fila(f,jid,i.usuario_id));
 const ids=new Set(),ops=new Set();let estado="fuera",anterior=null;
 for(const f of filas){
  const t=tiempo(f.created_at);
  exigir(!ids.has(f.id)&&(!f.operacion_id||!ops.has(f.operacion_id))&&(anterior===null||t>=anterior)&&t<=comprobado,"ZX_HISTORIAL_INVALIDO","Historial remoto incoherente");
  exigir(estado!=="fuera"||ids.size===0,"ZX_HISTORIAL_INVALIDO","Jornada remota cerrada");
  estado=siguiente(estado,f.tipo);ids.add(f.id);if(f.operacion_id)ops.add(f.operacion_id);anterior=t;
 }
 exigir(filas[0].tipo==="entrada"&&tiempo(filas[0].created_at)===inicio&&estado!=="fuera","ZX_BASE_NO_VERIFICADA","Entrada remota ausente o jornada cerrada");
 return {i,j:{...JSON.parse(JSON.stringify(j)),id:jid},filas,ids,ops,estado,anterior,comprobado,hasta};
}
function leerPendientes(b,pendientes){
 exigir(Array.isArray(pendientes),"ZX_HISTORIAL_INVALIDO","Movimientos pendientes no disponibles");
 let estado=b.estado,ultimo=b.anterior;
 const ops=new Set(b.ops),nuevos=[];
 for(const a of pendientes){
  const op=operacion(a?.operacion_id),t=tiempo(a?.created_at);
  exigir(a.usuario_id===b.i.usuario_id&&a.empresa_id===b.i.empresa_id&&identificador(a.jornada_id)===b.j.id,"ZX_CONFLICTO_IDENTIDAD","Movimiento de otra jornada o empresa");
  exigir(a.tipo!=="entrada"&&estado!=="fuera"&&!ops.has(op)&&t>=ultimo,"ZX_HISTORIAL_INVALIDO","Movimiento pendiente incoherente");
  if(nuevos.length===0)exigir(t>=b.comprobado&&t<b.hasta,"ZX_BASE_CADUCADA","Historial remoto caducado al perder conexión");
  estado=siguiente(estado,a.tipo);ultimo=t;ops.add(op);
  nuevos.push({...JSON.parse(JSON.stringify(a)),operacion_id:op,jornada_id:b.j.id});
 }
 return {estado,ultimo,ops,nuevos};
}
export function reconstruirContinuacionRemota({base,identidad:i,pendientes=[]}){
 const b=leerBase(base,i),p=leerPendientes(b,pendientes);
 return {jornada:b.j,estado:p.estado,cerrada:p.estado==="fuera",confirmados:b.filas.length,pendientes:p.nuevos.length,ultimo:instanteFichaje((p.nuevos.at(-1)||b.filas.at(-1)).created_at).ms};
}
export function prepararContinuacionRemota({base,identidad:i,pendientes=[],accion}){
 const b=leerBase(base,i),p=leerPendientes(b,pendientes);
 const op=operacion(accion?.operacion_id),t=tiempo(accion?.created_at);
 exigir(accion.usuario_id===b.i.usuario_id&&accion.empresa_id===b.i.empresa_id&&identificador(accion.jornada_id)===b.j.id,"ZX_CONFLICTO_IDENTIDAD","Movimiento de otra jornada o empresa");
 const evento={...JSON.parse(JSON.stringify(accion)),operacion_id:op,jornada_id:b.j.id};
 exigir(!Object.hasOwn(evento,"id"),"ZX_ID_INVALIDO","Un movimiento pendiente no tiene identificador remoto");
 const anterior=p.nuevos.find(a=>a.operacion_id===op);
 if(anterior){exigir(iguales(anterior,evento),"ZX_CONFLICTO_OPERACION","Operación repetida con datos distintos");return {evento:anterior,estado:p.estado,repetido:true};}
 exigir(!p.ops.has(op),"ZX_CONFLICTO_OPERACION","Operación ya confirmada en el servidor");
 exigir(accion.tipo!=="entrada"&&p.estado!=="fuera","ZX_TRANSICION_INVALIDA","No se puede iniciar de nuevo esta jornada");
 exigir(t>=p.ultimo,"ZX_RELOJ_INVALIDO","Hora anterior al último movimiento");
 if(!p.nuevos.length)exigir(t>=b.comprobado&&t<b.hasta,"ZX_BASE_CADUCADA","Historial remoto caducado al perder conexión");
 return {evento,estado:siguiente(p.estado,accion.tipo),repetido:false};
}
// Antes de enviar el primer pendiente, exigir que la jornada y su historial
// permanezcan iguales. Un conflicto requiere revisión, nunca una sobreescritura.
// Las filas deben utilizar la misma representación canónica que el proveedor.
export function verificarBaseAntesDeEnvio({base,identidad:i,lectura}){
 const b=leerBase(base,i);
 exigir(lectura?.completo===true&&lectura.usuario_id===b.i.usuario_id&&lectura.empresa_id===b.i.empresa_id,"ZX_CONFLICTO_REMOTO","Lectura remota incompleta");
 const j=lectura.jornada;
 exigir(j&&identificador(j.id)===b.j.id&&iguales({...j,id:b.j.id},b.j),"ZX_CONFLICTO_REMOTO","La jornada cambió en el servidor");
 exigir(Array.isArray(lectura.fichajes)&&lectura.fichajes.length===b.filas.length,"ZX_CONFLICTO_REMOTO","El historial cambió en el servidor");
 const nuevas=lectura.fichajes.map(f=>fila(f,b.j.id,b.i.usuario_id));
 exigir(iguales(nuevas,b.filas),"ZX_CONFLICTO_REMOTO","Hay movimientos modificados en el servidor");
 return {ok:true,jornada_id:b.j.id,confirmados:b.filas.length};
}
