// Adaptador de historial real de Pruebas V1001. Solo lectura.
// La función rpc y la sesión provienen del acceso autenticado existente.
// No guarda tokens ni crea sesiones offline; no autoriza escrituras.
import {estadoInicial} from "../../original-v1001/motor.mjs";
import {instanteFichaje} from "../../original-v1001/estado.mjs";
import {planificar} from "./plan_movimientos_v1001.mjs";
export const ZX_VERSION="1001";
const RPC="zx_historial_movimientos_pruebas_v1";
const RPC_PROPIO="zx_historial_propio_pruebas_v1";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fallo=c=>Object.assign(Error(c),{codigo:c});
const copia=x=>JSON.parse(JSON.stringify(x));
export function crearAdaptadorHistorial(opciones){
 return crearAdaptador(opciones,RPC);
}
export function crearAdaptadorHistorialPropio(opciones){
 return crearAdaptador(opciones,RPC_PROPIO);
}
function crearAdaptador({sesion,rpc,ahora=()=>new Date().toISOString()},nombreRpc){
 if([sesion,rpc,ahora].some(f=>typeof f!=="function"))throw fallo("ZX_DEPENDENCIAS_INVALIDAS");
 let vinculo=null,enCurso=null,bloqueado=null;
 function acceso(){
  const s=sesion();
  if(s?.entorno!=="pruebas"||!uuid.test(s.propietario||"")||typeof s.generacion!=="string"||!s.generacion||s.vigente!==true)throw fallo("ZX_SESION_INVALIDA");
  return {entorno:s.entorno,propietario:s.propietario,generacion:s.generacion};
 }
 const misma=(a,b)=>a?.entorno===b?.entorno&&a?.propietario===b?.propietario&&a?.generacion===b?.generacion;
 function exigir(s){let actual;try{actual=acceso();}catch{throw fallo("ZX_SESION_MODIFICADA");}if(!misma(s,actual))throw fallo("ZX_SESION_MODIFICADA");}
 function cuenta(){
  try{const s=acceso();if(!misma(s,vinculo))return null;return copia(vinculo);}catch{return null;}
 }
 async function consultar(s){
  exigir(s);
  const r=copia(await rpc(nombreRpc,{},s.generacion));
  exigir(s);
  if(r?.version!==1||r.entorno!=="pruebas"||r.empresa_id!=="allcalor-pruebas"||r.propietario!==s.propietario||!uuid.test(r.usuario_id||"")||r.cobertura_completa!==true||r.otras_jornadas_abiertas!==false||r.escritura_permitida!==false||r.borrado_local_permitido!==false||r.sincronizacion_dispositivo_verificada!==false)throw fallo("ZX_LECTURA_NO_VERIFICADA");
  let t,l;try{t=instanteFichaje(ahora()).micro;l=instanteFichaje(r.leida_en).micro;}catch{throw fallo("ZX_LECTURA_NO_VERIFICADA");}
  if(l>t||t-l>30000000n)throw fallo("ZX_LECTURA_CADUCADA");
  const c={...s,usuario_id:r.usuario_id,empresa_id:r.empresa_id};
  if(misma(s,vinculo)&&vinculo.usuario_id!==c.usuario_id){bloqueado=s;vinculo=null;throw fallo("ZX_IDENTIDAD_MODIFICADA");}
  const local={...estadoInicial(),jornadas:r.jornadas};
  try{const p=planificar({local,servidor:r,cuenta:c,vinculaciones:[]});if(p.bloqueo||p.siguiente||r.jornadas.some(j=>j.eventos.some(e=>instanteFichaje(e.fecha).micro>t)))throw Error("Historial");}catch{throw fallo("ZX_HISTORIAL_NO_VERIFICADO");}
  exigir(s);vinculo=c;
  return copia(r);
 }
 function cargar(){
  let s;try{s=acceso();}catch(e){return Promise.reject(e);}
  if(misma(s,bloqueado))return Promise.reject(fallo("ZX_IDENTIDAD_MODIFICADA"));
  if(enCurso){if(misma(s,enCurso.s))return enCurso.p;return Promise.reject(fallo("ZX_SESION_MODIFICADA"));}
  const p=consultar(s).finally(()=>{if(enCurso?.p===p)enCurso=null;});enCurso={s,p};return p;
 }
 async function leerServidor(solicitud){
  const c=cuenta();
  if(!c||!misma(c,solicitud)||c.usuario_id!==solicitud.usuario_id||c.empresa_id!==solicitud.empresa_id)throw fallo("ZX_SESION_MODIFICADA");
  const r=await cargar();
  if(r.usuario_id!==c.usuario_id||!misma(c,cuenta()))throw fallo("ZX_SESION_MODIFICADA");
  return r;
 }
 return Object.freeze({cargar,cuenta,leerServidor});
}
