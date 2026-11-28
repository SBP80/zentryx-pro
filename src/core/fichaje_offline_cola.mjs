// V1003 - No iniciar otra jornada con una continuación remota pendiente.
// V1002 - Excluir jornadas confirmadas sin ocultar confirmaciones parciales.
// V1001 - Registro local compuesto en la cola común. Candidato sin conexión al módulo UI.
// Una entrada contiene la jornada y el primer fichaje en una sola escritura.
// Los registros quedan pendientes, no se entregan al sincronizador antiguo.
import {prepararMovimiento,reconstruirEstado} from "./fichaje_offline_estado.mjs";
export const ZX_VERSION="1003";
const ACTION="fichaje_local_v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function texto(x){if(typeof x!=="string"||!x.trim())throw fallo("ZX_IDENTIDAD_INVALIDA","Identidad no válida");return x;}
function id(x){if(typeof x!=="string"||!UUID.test(x))throw fallo("ZX_OPERACION_INVALIDA","Identificador no válido");return x.toLowerCase();}
function hora(x){const t=typeof x==="string"?Date.parse(x):NaN;if(!Number.isFinite(t))throw fallo("ZX_FECHA_INVALIDA","Fecha no válida");return t;}
function copia(x){return JSON.parse(JSON.stringify(x));}
function mismos(a,b){if(a===b)return true;if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b))return false;const k=Object.keys(a).sort(),l=Object.keys(b).sort();return k.length===l.length&&k.every((x,i)=>x===l[i]&&mismos(a[x],b[x]));}
function identidad(s){return {usuario_id:texto(s?.usuario_id),empresa_id:texto(s?.empresa_id)};}
function leer(backend,s){
 if(typeof backend?.queue?.getStrict!=="function"||typeof backend?.queue?.add!=="function")throw fallo("ZX_COLA_NO_DISPONIBLE","Cola verificada no disponible");
 const lista=backend.queue.getStrict();
 const registros=lista.filter(x=>x&&x.action===ACTION&&x.user_id===s.usuario_id&&x.empresa_id===s.empresa_id);
 const estados=new Map();
 for(const r of registros){
  if(r.table!=="fichajes"||!["pending","synced"].includes(r.status)||r.data?.usuario_id!==s.usuario_id||r.data?.empresa_id!==s.empresa_id||id(r.id)!==id(r.data?.evento?.operacion_id))
   throw fallo("ZX_COLA_CONFLICTO","Registro local no verificable");
  const j=id(r.data.evento.jornada_operacion_id);
  if(estados.has(j)&&estados.get(j)!==r.status)throw fallo("ZX_COLA_CONFLICTO","Confirmación parcial de jornada");
  estados.set(j,r.status);
 }
 return registros.filter(r=>r.status==="pending");
}
function agrupar(registros,s){
 const mapa=new Map();
 for(const r of registros){
  const d=r.data,j=id(d.evento.jornada_operacion_id);
  if(!mapa.has(j))mapa.set(j,{jornada:null,eventos:[],datos:[]});
  const g=mapa.get(j);
  if(d.evento.tipo==="entrada"){
   if(g.jornada||!d.jornada||id(d.jornada.operacion_id)!==j||d.jornada.usuario_id!==s.usuario_id||d.jornada.estado!=="abierta"||hora(d.jornada.entrada)!==hora(d.evento.created_at))
    throw fallo("ZX_COLA_CONFLICTO","Entrada local sin jornada válida");
   g.jornada=d.jornada;
  }else if(d.jornada!==null)throw fallo("ZX_COLA_CONFLICTO","Jornada repetida en movimiento");
  g.eventos.push(d.evento);g.datos.push(d);
 }
 for(const [j,g] of mapa){
  if(!g.jornada)throw fallo("ZX_COLA_CONFLICTO","Falta la entrada de la jornada local");
  g.estado=reconstruirEstado(g.eventos,s.usuario_id,j);
 }
 return mapa;
}
export function consultarJornadasLocales(backend,ident){
 const s=identidad(ident),mapa=agrupar(leer(backend,s),s);
 return [...mapa.values()].map(g=>copia(g));
}
const campos=["usuario","nombre","lat","lng","direccion","dispositivo","vehiculo_id","vehiculo_matricula","km_vehiculo"];
function detalles(accion){const d={};for(const k of campos)if(Object.hasOwn(accion,k))d[k]=accion[k];return copia(d);}
export function guardarMovimientoLocal(backend,{identidad:ident,accion,jornada=null,entradaAutorizada=false,sinJornadaRemotaVerificada=false}){
 const s=identidad(ident),j=id(accion?.jornada_operacion_id),op=id(accion?.operacion_id);
 if(accion.usuario_id!==s.usuario_id)throw fallo("ZX_CONFLICTO_IDENTIDAD","Movimiento de otro usuario");
 if(backend.queue.getStrict().some(r=>r?.action==="fichaje_continuacion_v1"&&r.user_id===s.usuario_id&&r.empresa_id===s.empresa_id&&r.status!=="synced"))throw fallo("ZX_CONTINUACION_PENDIENTE","Existe una continuación de jornada remota sin confirmar");
 const registros=leer(backend,s),mapa=agrupar(registros,s);
 const grupo=mapa.get(j);
 if(backend.queue.getStrict().some(r=>r&&r.action===ACTION&&r.user_id===s.usuario_id&&r.empresa_id===s.empresa_id&&r.status==='synced'&&(r.id===op||r.data?.evento?.jornada_operacion_id===j)))throw fallo('ZX_JORNADA_CONFIRMADA','La jornada ya está confirmada');
 const hist=grupo?.eventos||[];
 const anterior=registros.find(r=>id(r.id)===op);
 if(anterior){
  const d=anterior.data;
  if(id(d.evento.jornada_operacion_id)!==j||d.evento.tipo!==accion.tipo||hora(d.evento.created_at)!==hora(accion.created_at)||!mismos(d.detalles,detalles(accion))||(accion.tipo==="entrada"&&!mismos(d.jornada,jornada)))
   throw fallo("ZX_CONFLICTO_OPERACION","Operación repetida con datos distintos");
  return {guardado:true,pendiente:true,repetido:true,estado:grupo.estado.estado,evento:copia(d.evento)};
 }
 if(accion.tipo==="entrada"){
  if(grupo||[...mapa.values()].some(g=>!g.estado.cerrada))throw fallo("ZX_JORNADA_ABIERTA","Ya existe una jornada local abierta");
  if(sinJornadaRemotaVerificada!==true)throw fallo("ZX_JORNADA_NO_VERIFICADA","Falta comprobar que no existe una jornada remota abierta");
  if(!jornada||id(jornada.operacion_id)!==j||jornada.usuario_id!==s.usuario_id||jornada.estado!=="abierta"||Object.hasOwn(jornada,"id")||!/^\d{4}-\d{2}-\d{2}$/.test(jornada.fecha)||hora(jornada.entrada)!==hora(accion.created_at))throw fallo("ZX_JORNADA_INVALIDA","Datos de jornada no válidos");
 }else if(!grupo||jornada!==null)throw fallo("ZX_JORNADA_PENDIENTE","Falta jornada local original");
 const plan=prepararMovimiento({eventos:hist,usuarioActual:s.usuario_id,jornadaOperacion:j,accion,entradaAutorizada});
 const data=copia({...s,jornada:accion.tipo==="entrada"?jornada:null,evento:plan.evento,detalles:detalles(accion)});
 // Un solo item persistente para la jornada y su entrada, sin cachés adicionales.
 const item=backend.queue.add({id:op,table:"fichajes",action:ACTION,field:"operacion_id",value:op,user_id:s.usuario_id,empresa_id:s.empresa_id,data,reason:"fichaje_local"});
 const persistido=leer(backend,s).find(r=>r.id===op);
 if(!item||item.id!==op||!persistido||!mismos(persistido.data,data))throw fallo("ZX_QUEUE_STORAGE","No se ha confirmado el guardado local");
 return {guardado:true,pendiente:true,repetido:false,estado:plan.estado,evento:copia(plan.evento)};
}
