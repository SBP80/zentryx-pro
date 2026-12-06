// V1007: recuperación de una jornada cerrada completa. No borra la copia local.
import {planificar} from "./plan_movimientos_v1001.mjs";
import {fechaLocal} from "../../original-v1001/motor.mjs";
import {instanteFichaje} from "../../original-v1001/estado.mjs";
export const ZX_VERSION="1007";
const misma=(a,b)=>a&&b&&["entorno","empresa_id","propietario","usuario_id","generacion"].every(k=>a[k]===b[k]);
const estado=(codigo,datos={})=>({version:ZX_VERSION,codigo,...datos,borrado_local_permitido:false});
const copia=x=>JSON.parse(JSON.stringify(x));
export function crearRecuperacionLocal({sesion,leerLocal,leerServidor,peticion,online=()=>true,ahora=()=>new Date().toISOString(),habilitar=false}){
 let tarea=null;
 async function ejecutar(s){
  const vigente=()=>misma(s,sesion());
  async function cargar(){
   if(!vigente()||!online())throw Error("ZX_SESION_INVALIDA");
   const l=copia(await leerLocal(s));if(!vigente())throw Error("ZX_SESION_MODIFICADA");
   const r=copia(await leerServidor(s));if(!vigente())throw Error("ZX_SESION_MODIFICADA");
   const t=instanteFichaje(ahora()).micro,leido=instanteFichaje(r.leida_en).micro;
   if(leido>t||t-leido>30000000n||r.escritura_permitida!==false||r.borrado_local_permitido!==false||r.sincronizacion_dispositivo_verificada!==false)throw Error("ZX_LECTURA_NO_VERIFICADA");
   return {local:l.local,plan:planificar({local:l.local,servidor:r,cuenta:s,vinculaciones:l.vinculaciones})};
  }
  if(!online())return estado("ZX_SIN_CONEXION");
  try{
   const a=await cargar();if(a.plan.bloqueo)return estado(a.plan.bloqueo);
   const p=a.plan.siguiente;
   if(!p)return estado("ZX_HISTORIAL_COINCIDE",{pendientes:0});
   const pendientes=a.plan.filas.filter(f=>f.estado==="pendiente").length;
   if(p.fecha_jornada>=fechaLocal(ahora()))return estado("ZX_ESCRITURA_DESACTIVADA",{pendientes});
   const j=a.local.jornadas.find(x=>x.id===p.jornada_id);
   if(!j||j.eventos.at(-1)?.tipo!=="salida"||a.plan.filas.filter(f=>f.jornada_id===j.id).some(f=>f.estado!=="pendiente"))return estado("ZX_RECUPERACION_REQUIERE_REVISION",{pendientes});
   if(!vigente()||!online())return estado("ZX_SESION_INVALIDA");
   const r=await peticion({accion:"revisar",jornada:copia(j)},s.generacion);
   if(!vigente())return estado("ZX_SESION_MODIFICADA");
   if(r.status!==200||r.body.codigo!=="ZX_REVISION_CORRECTA")return estado(r.body.codigo,{pendientes});
   const v=r.body.resultado;
   if(r.body.guardado!==false||v?.fecha!==j.fecha||v.fichajes!==j.eventos.length||! /^[a-f0-9]{64}$/.test(v.huella||"")||!Number.isSafeInteger(v.revision)||v.revision<1)return estado("ZX_RESPUESTA_INVALIDA",{pendientes});
   if(habilitar!==true)return estado("ZX_RECUPERACION_REVISADA",{pendientes,resultado:v});
   if(!vigente()||!online())return estado("ZX_SESION_INVALIDA");
   let envio;try{envio=await peticion({accion:"confirmar",jornada:copia(j),huella:v.huella,revision:v.revision},s.generacion);}catch{}
   if(!vigente())return estado("ZX_SESION_MODIFICADA");
   if(!online())return estado("ZX_CONFIRMACION_PENDIENTE",{pendientes});
   let b;try{b=await cargar();}catch{return estado("ZX_CONFIRMACION_PENDIENTE",{pendientes});}
   if(b.plan.bloqueo)return estado(b.plan.bloqueo);
   const filas=b.plan.filas.filter(f=>f.jornada_id===j.id);
   if(filas.length===j.eventos.length&&filas.every(f=>f.estado==="confirmado"))return estado("ZX_JORNADA_COTEJADA",{pendientes:b.plan.filas.filter(f=>f.estado==="pendiente").length});
   const codigo=envio?.body?.codigo;
   return estado(envio?.status===409&&["ZX_CONFIRMACION_DESACTIVADA","ZX_CONDICIONES_NO_VERIFICADAS","ZX_HUELLA_NO_CONFIRMADA","ZX_CONFIRMACION_REQUERIDA","ZX_COINCIDENCIAS"].includes(codigo)?codigo:"ZX_CONFIRMACION_PENDIENTE",{pendientes});
  }catch{return estado("ZX_REVISION_REQUERIDA");}
 }
 function sincronizar(){
  const s=copia(sesion()??null);if(!s)return Promise.resolve(estado("ZX_SESION_INVALIDA"));
  if(tarea)return misma(s,tarea.s)?tarea.p:Promise.resolve(estado("ZX_SESION_MODIFICADA"));
  const p=ejecutar(s).finally(()=>{if(tarea?.p===p)tarea=null;});tarea={s,p};return p;
 }
 return Object.freeze({sincronizar});
}
