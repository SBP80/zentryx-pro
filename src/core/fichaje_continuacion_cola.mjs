// V1001 - Persistencia de continuación remota en la cola común.
// El primer pendiente conserva la base remota completa; los siguientes solo el movimiento.
// Sin escrituras remotas. No se carga todavía en app.html.
import {prepararContinuacionRemota,reconstruirContinuacionRemota} from "./fichaje_offline_continuacion.mjs";
export const ZX_VERSION="1001";
const ACTION="fichaje_continuacion_v1";
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,codigo,msg){if(!ok)throw fallo(codigo,msg);}
const copia=x=>JSON.parse(JSON.stringify(x));
function canon(x){if(Array.isArray(x))return x.map(canon);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])]));return x;}
const iguales=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
function leer(backend,i){
 exigir(typeof i?.usuario_id==="string"&&i.usuario_id.trim()&&typeof i?.empresa_id==="string"&&i.empresa_id.trim(),"ZX_SESION_INVALIDA","Identidad no válida");
 exigir(typeof backend?.queue?.getStrict==="function"&&typeof backend?.queue?.add==="function","ZX_COLA_NO_DISPONIBLE","Cola verificada no disponible");
 return backend.queue.getStrict().filter(r=>r&&r.user_id===i.usuario_id&&r.empresa_id===i.empresa_id);
}
export function consultarContinuacionLocal(backend,i){
 const lista=leer(backend,i);
 const registros=lista.filter(r=>r.action===ACTION);
 const pendientes=registros.filter(r=>r.status!=="synced");
 if(!pendientes.length)return null;
 const base=pendientes[0]?.data?.base,j=String(base?.jornada?.id??"");
 const ops=new Set();
 const eventos=pendientes.map((r,k)=>{
  const d=r.data,e=d?.evento;
  exigir(r.table==="fichajes"&&r.status==="pending"&&d?.usuario_id===i.usuario_id&&d?.empresa_id===i.empresa_id&&e?.usuario_id===i.usuario_id&&e?.empresa_id===i.empresa_id&&e?.jornada_id===j&&e?.operacion_id===r.id&&!ops.has(r.id)&&(k===0?!!d.base:d.base===null),"ZX_COLA_CONFLICTO","Continuación local incompleta o incoherente");
  ops.add(r.id);return e;
 });
 exigir(!registros.some(r=>r.status==="synced"&&(r.data?.evento?.jornada_id===j||ops.has(r.id))),"ZX_COLA_CONFLICTO","Confirmación parcial de continuación");
 const estado=reconstruirContinuacionRemota({base,identidad:i,pendientes:eventos});
 return copia({base,eventos,datos:pendientes.map(r=>r.data),...estado});
}
export function guardarContinuacionLocal(backend,{identidad:i,accion,base=null}){
 const lista=leer(backend,i);
 exigir(!lista.some(r=>r.action==="fichaje_local_v1"&&r.status!=="synced"),"ZX_JORNADA_LOCAL_PENDIENTE","Existe una jornada iniciada localmente sin confirmar");
 const actual=consultarContinuacionLocal(backend,i);
 if(actual&&base!==null)exigir(iguales(actual.base,base),"ZX_CONFLICTO_REMOTO","No se puede sustituir la base de una jornada pendiente");
 const original=actual?.base||base;
 exigir(original,"ZX_BASE_NO_VERIFICADA","Falta historial remoto verificado");
 exigir(!lista.some(r=>r.action===ACTION&&r.status==="synced"&&(r.data?.evento?.jornada_id===String(original.jornada?.id)||r.id===accion?.operacion_id)),"ZX_JORNADA_CONFIRMADA","La continuación ya está confirmada");
 const plan=prepararContinuacionRemota({base:original,identidad:i,pendientes:actual?.eventos||[],accion});
 if(plan.repetido)return {guardado:true,pendiente:true,...plan};
 const evento=plan.evento,op=evento.operacion_id;
 exigir(!lista.some(r=>r.id===op),"ZX_CONFLICTO_OPERACION","Identificador ya utilizado");
 const data=copia({usuario_id:i.usuario_id,empresa_id:i.empresa_id,base:actual?null:original,evento});
 const item=backend.queue.add({id:op,table:"fichajes",action:ACTION,field:"operacion_id",value:op,user_id:i.usuario_id,empresa_id:i.empresa_id,data,reason:"fichaje_continuacion"});
 const guardado=consultarContinuacionLocal(backend,i);
 exigir(item?.id===op&&guardado?.datos.some(d=>iguales(d,data)),"ZX_QUEUE_STORAGE","No se confirmó el guardado local");
 return {guardado:true,pendiente:true,...plan};
}
