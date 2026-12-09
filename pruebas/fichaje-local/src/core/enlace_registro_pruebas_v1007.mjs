// ZX Fichaje V1001: enlace de historial, registro y cotejo. Solo Pruebas.
// No realiza escrituras remotas. La sesión debe venir del acceso autenticado.
import {crearAdaptadorHistorial,crearAdaptadorHistorialPropio} from "./adaptador_historial_pruebas_v1001.mjs";
import {crearRegistroVinculado} from "./registro_vinculado_v1001.mjs";
import {crearRecuperacionLocal} from "./recuperacion_local_v1007.mjs";
export const ZX_VERSION="1007";
const fallo=c=>Object.assign(Error(c),{codigo:c});
const misma=(a,b)=>!!a&&!!b&&a.entorno===b.entorno&&a.propietario===b.propietario&&a.usuario_id===b.usuario_id&&a.empresa_id===b.empresa_id&&a.generacion===b.generacion;
export function crearEnlaceRegistro({indexedDB,sesion,rpc,online=()=>true,ahora=()=>new Date().toISOString(),nuevoId=()=>crypto.randomUUID(),recuperacion,habilitarRecuperacion=false,soloProvisional=false}){
 if(typeof indexedDB?.open!=="function"||[sesion,rpc,online,ahora,nuevoId].some(f=>typeof f!=="function"))throw fallo("ZX_DEPENDENCIAS_INVALIDAS");
 const fabricaHistorial=soloProvisional?crearAdaptadorHistorialPropio:crearAdaptadorHistorial;
 const historial=fabricaHistorial({sesion,rpc,ahora});
 const registro=crearRegistroVinculado({indexedDB,sesion:historial.cuenta,leerServidor:historial.leerServidor,online,ahora,nuevoId});
 if(!soloProvisional&&typeof recuperacion!=="function")throw fallo("ZX_DEPENDENCIAS_INVALIDAS");
 const coordinador=soloProvisional?null:crearRecuperacionLocal({sesion:historial.cuenta,leerLocal:registro.leerLocal,leerServidor:historial.leerServidor,online,ahora,peticion:recuperacion,habilitar:habilitarRecuperacion});
 let activa=null;
 const cuenta=()=>{const c=historial.cuenta();return misma(c,activa)?c:null;};
 const exigir=()=>{const c=cuenta();if(!c)throw fallo("ZX_REGISTRO_NO_ACTIVADO");return c;};
 async function activar(){
  if(!online())throw fallo("ZX_PRIMERA_LECTURA_NECESARIA");
  // No activar botones hasta completar la lectura y confirmar el registro.
  await historial.cargar();
  const c=historial.cuenta();
  if(!c)throw fallo("ZX_SESION_MODIFICADA");
  const r=await registro.inicializar();
  if(!misma(c,historial.cuenta()))throw fallo("ZX_SESION_MODIFICADA");
  activa=c;
  return r;
 }
 async function leerLocal(){
  const c=exigir();
  const r=await registro.leerLocal(c);
  if(!misma(c,cuenta()))throw fallo("ZX_SESION_MODIFICADA");
  return r;
 }
 async function marcar(tipo,opciones){
  const c=exigir();
  const r=await registro.marcar(tipo,opciones);
  if(!misma(c,cuenta()))throw fallo("ZX_SESION_MODIFICADA");
  return r;
 }
 async function cotejar(){
  const c=exigir();
  if(!coordinador)throw fallo("ZX_ESCRITURA_DESACTIVADA");
  const r=await coordinador.sincronizar();
  if(!misma(c,cuenta()))throw fallo("ZX_SESION_MODIFICADA");
  return r;
 }
 return Object.freeze({activar,cuenta,leerLocal,marcar,cotejar});
}
