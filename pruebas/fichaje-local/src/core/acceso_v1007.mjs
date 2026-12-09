// ZX Fichaje V1007: sesión real de Pruebas y permiso local firmado por servidor.
import {crearAccesoHistorialPruebas,crearAccesoHistorialIntegradoPruebas} from "./acceso_historial_pruebas_v1007.mjs";
import {crearAdaptadorHistorialPropio} from "./adaptador_historial_pruebas_v1001.mjs";
import {crearEnlaceRegistro} from "./enlace_registro_pruebas_v1007.mjs";
import {crearClientePermisoLocal} from "./cliente_permiso_local_v1001.mjs";
import {crearAccesoPermisoGuardado} from "./acceso_permiso_guardado_v1001.mjs";
export const ZX_VERSION="1007";
const fallo=c=>Object.assign(Error(c),{codigo:c});
const campos=["entorno","empresa_id","propietario","usuario_id"];
const identidad=c=>Object.fromEntries(campos.map(k=>[k,c[k]]));
const misma=(a,b)=>a&&b&&campos.every(k=>a[k]===b[k]);
export function crearAccesoV1007(opciones){return crearAcceso(opciones,false);}
export function crearAccesoV1008(opciones){return crearAcceso(opciones,true);}
export function crearAccesoV1009(opciones){return crearAcceso({...opciones,habilitarRecuperacion:false},true,true);}
function crearAcceso({indexedDB,clavePublica,origen,emisorId,claveEmisorSPKI,fetcher=globalThis.fetch.bind(globalThis),online=()=>navigator.onLine,reloj=()=>Date.now(),crypto=globalThis.crypto,nuevoId=()=>crypto.randomUUID(),habilitarRecuperacion=false},historialIntegrado,capturaProvisional=false){
 if(globalThis.location?.origin!==origen)throw fallo("ZX_CONFIG_INVALIDA");
 // Vercel Authentication requiere cookie de acceso solo en el mismo origen.
 const fetchSeguro=(url,o)=>fetcher(url,new URL(url).origin===origen?{...o,credentials:"same-origin"}:o);
 const fabricaAcceso=historialIntegrado?crearAccesoHistorialIntegradoPruebas:crearAccesoHistorialPruebas;
 const acceso=fabricaAcceso({clavePublica,fetcher:fetchSeguro,reloj,origenEmisor:origen});
 const historialDeps={sesion:acceso.sesion,rpc:acceso.rpc,ahora:()=>new Date(reloj()).toISOString()};
 const historialPropio=historialIntegrado&&!capturaProvisional?crearAdaptadorHistorialPropio(historialDeps):null;
 const enlaceProvisional=capturaProvisional?crearEnlaceRegistro({indexedDB,...historialDeps,online,nuevoId,soloProvisional:true}):null;
 // Una clave vacía indica que Preview no tiene emisor del permiso offline.
 // El acceso online conserva la sesión y la lectura autorizada de Supabase.
 const sinEmisor=(claveEmisorSPKI instanceof ArrayBuffer||ArrayBuffer.isView(claveEmisorSPKI))&&claveEmisorSPKI.byteLength===0;
 const enlace=crearEnlaceRegistro({indexedDB,sesion:acceso.sesion,rpc:acceso.rpc,online,ahora:()=>new Date(reloj()).toISOString(),
  nuevoId,recuperacion:acceso.recuperacion,habilitarRecuperacion:!sinEmisor&&habilitarRecuperacion});
 const sesionOnline=()=>{const c=enlace.cuenta(),s=acceso.sesion();return c&&s?{...c,vigente:true}:null;};
 const local=sinEmisor?null:crearAccesoPermisoGuardado({indexedDB,origen,emisorId,claveEmisorSPKI,sesionOnline,crypto,reloj,nuevoId});
 const cliente=local?crearClientePermisoLocal({origen,peticion:b=>{const s=sesionOnline();if(!s||!online())throw fallo("ZX_SESION_INVALIDA");return acceso.permisoLocal(b,s.generacion);}}):null;
 function exigirEmisor(){if(!local)throw fallo("ZX_PERMISO_LOCAL_NO_CONFIGURADO");}
 let modo=null,cuentaLocal=null,pendiente=null,g=0;
 function cerrarLocal(){g++;modo=null;cuentaLocal=null;pendiente=null;cliente?.cancelar();local?.cerrar();acceso.cerrarLocal();}
 const cuenta=()=>modo==="local"?cuentaLocal:modo==="online"?enlace.cuenta():modo==="provisional"?enlaceProvisional.cuenta():modo==="historial"?historialPropio.cuenta():null;
 async function entrar(c,k){
  cerrarLocal();const n=g;
  try{
   const s=await acceso.entrar(c,k);
   try{
    const r=await enlace.activar();
    if(n!==g||enlace.cuenta()?.generacion!==s.generacion)throw fallo("ZX_SESION_MODIFICADA");
    modo="online";return r;
   }catch(e){
    if(!historialIntegrado||e?.codigo!=="ZX_HISTORIAL_PILOTO_DENEGADO"||n!==g)throw e;
    if(enlaceProvisional){
     const r=await enlaceProvisional.activar();
     if(n!==g||enlaceProvisional.cuenta()?.generacion!==s.generacion)throw fallo("ZX_SESION_MODIFICADA");
     modo="provisional";return r;
    }
    const r=await historialPropio.cargar();
    if(n!==g||historialPropio.cuenta()?.generacion!==s.generacion)throw fallo("ZX_SESION_MODIFICADA");
    modo="historial";return r;
   }
  }catch(e){if(n===g)cerrarLocal();throw e;}
 }
 async function prepararVinculo(credencial){exigirEmisor();const s=sesionOnline(),n=g;if(modo!=="online"||!s||!online())throw fallo("ZX_SESION_INVALIDA");const p=await cliente.preparar(credencial);if(n!==g||!misma(s,sesionOnline()))throw fallo("ZX_SESION_MODIFICADA");pendiente={cuenta:identidad(s),generacion:s.generacion};return p;}
 async function confirmarVinculo(asercion){exigirEmisor();const p=pendiente,n=g;pendiente=null;if(!p||sesionOnline()?.generacion!==p.generacion)throw fallo("ZX_SESION_INVALIDA");const sobre=await cliente.confirmar(asercion);if(n!==g||sesionOnline()?.generacion!==p.generacion)throw fallo("ZX_SESION_MODIFICADA");const r=await local.instalar(sobre,p.cuenta);if(n!==g)throw fallo("ZX_SESION_MODIFICADA");return {...r,cuenta:p.cuenta};}
 async function prepararLocal(c){exigirEmisor();cerrarLocal();const n=g,p=await local.preparar(c);if(n!==g)throw fallo("ZX_SESION_MODIFICADA");pendiente={cuenta:identidad(c),local:true};return p;}
 async function confirmarLocal(a){exigirEmisor();const p=pendiente,n=g;pendiente=null;if(!p?.local)throw fallo("ZX_SESION_INVALIDA");await local.confirmar(a);if(n!==g)throw fallo("ZX_SESION_MODIFICADA");cuentaLocal=p.cuenta;modo="local";}
 async function usar(m,...a){const n=g,s=modo;try{if(s==="historial"||!cuenta())throw fallo("ZX_SESION_INVALIDA");const r=await (s==="local"?local:s==="provisional"?enlaceProvisional:enlace)[m](...a);if(n!==g)throw fallo("ZX_SESION_MODIFICADA");return r;}catch(e){if(s==="local"&&n===g)cerrarLocal();throw e;}}
 async function marcar(...a){if(modo!=="provisional"&&!local&&!online())throw fallo("ZX_SIN_CONEXION");return usar("marcar",...a);}
 return Object.freeze({entrar,cerrarLocal,cuenta,prepararVinculo,confirmarVinculo,prepararLocal,confirmarLocal,leerLocal:()=>usar("leerLocal"),marcar,cotejar:()=>{if(modo!=="online")throw fallo("ZX_SESION_INVALIDA");return usar("cotejar");},modo:()=>modo,permisoLocalDisponible:()=>local!==null});
}
