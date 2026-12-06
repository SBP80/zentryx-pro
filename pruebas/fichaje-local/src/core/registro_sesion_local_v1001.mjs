// V1001: acceso local a un registro previamente vinculado; nunca crea historial ni envía datos.
// La emisión, el almacenamiento del permiso y la configuración de confianza aún deben autorizarse.
import {crearSesionLocalPersistente} from "./sesion_local_persistente_v1001.mjs";
import {crearRegistroVinculado} from "./registro_vinculado_v1001.mjs";
export const ZX_VERSION="1001";
const fallo=c=>Object.assign(Error(c),{codigo:c});
export function crearRegistroSesionLocal({indexedDB,origen,emisorId,claveEmisorSPKI,avanzarMaximo,crypto=globalThis.crypto,reloj=()=>Date.now(),nuevoId=()=>crypto.randomUUID()}){
 const acceso=crearSesionLocalPersistente({origen,emisorId,claveEmisorSPKI,avanzarMaximo,crypto,reloj});
 let generacion=0,ocupado=false,autorizacion=null,ultimo=-1;
 function cerrar(){generacion++;autorizacion=null;acceso.cerrar();}
 function vigente(){
  if(!autorizacion)return null;
  const t=reloj();
  if(!Number.isSafeInteger(t)||t<ultimo||t>=autorizacion.venceMs){cerrar();return null;}
  ultimo=t;
  return {...autorizacion.cuenta,generacion:String(generacion)};
 }
 const registro=crearRegistroVinculado({indexedDB,sesion:vigente,online:()=>false,leerServidor:async()=>{throw fallo("ZX_ESCRITURA_DESACTIVADA");},ahora:()=>new Date(reloj()).toISOString(),nuevoId});
 async function exclusivo(fn){
  if(ocupado)throw fallo("ZX_OPERACION_EN_CURSO");
  ocupado=true;try{return await fn();}finally{ocupado=false;}
 }
 async function preparar(sobre,cuenta){
  return exclusivo(async()=>{cerrar();const g=generacion;const r=await acceso.preparar(sobre,cuenta);if(g!==generacion)throw fallo("ZX_SESION_MODIFICADA");return r;});
 }
 async function confirmar(asercion){
  return exclusivo(async()=>{const g=generacion;const a=await acceso.confirmar(asercion);if(g!==generacion)throw fallo("ZX_SESION_MODIFICADA");autorizacion=a;try{
   // Solo un registro creado durante una sesión online verificada puede abrirse.
   await registro.leerLocal();if(g!==generacion||!vigente())throw fallo("ZX_SESION_MODIFICADA");return a;
  }catch(e){cerrar();throw e;}});
 }
 async function operar(fn){
  return exclusivo(async()=>{
   const g=generacion;
   const a=await acceso.consultar();
   if(g!==generacion||!autorizacion||!a||a.permisoId!==autorizacion.permisoId){if(g===generacion)cerrar();throw fallo("ZX_SESION_LOCAL_DENEGADA");}
   if(!vigente())throw fallo("ZX_SESION_LOCAL_DENEGADA");
   // El registro comprueba de nuevo la generación y el reloj al leer y al confirmar la transacción.
   return fn();
  });
 }
 return Object.freeze({preparar,confirmar,cerrar,leerLocal:()=>operar(()=>registro.leerLocal()),marcar:(tipo,opciones)=>operar(()=>registro.marcar(tipo,opciones))});
}
