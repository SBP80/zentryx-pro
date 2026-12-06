// Vincula permiso firmado persistido con registro existente. Sin sesión remota ni envío.
import {crearAlmacenPermisoLocal} from "./almacen_permiso_local_v1001.mjs";
import {crearRegistroSesionLocal} from "./registro_sesion_local_v1001.mjs";
export const ZX_VERSION="1001";
const fallo=()=>Object.assign(Error("ZX_ACCESO_LOCAL_DENEGADO"),{codigo:"ZX_ACCESO_LOCAL_DENEGADO"});
export function crearAccesoPermisoGuardado({indexedDB,origen,emisorId,claveEmisorSPKI,sesionOnline,crypto=globalThis.crypto,reloj=()=>Date.now(),nuevoId=()=>crypto.randomUUID()}){
 const deps={indexedDB,origen,emisorId,claveEmisorSPKI,crypto,reloj};
 const almacen=crearAlmacenPermisoLocal({...deps,sesionOnline});
 let servicio=null,cuentaActual=null,generacion=0,ocupado=false;
 function cerrar(){generacion++;servicio?.cerrar();servicio=null;cuentaActual=null;}
 async function exclusivo(fn){if(ocupado)throw fallo();ocupado=true;try{return await fn();}finally{ocupado=false;}}
 async function instalar(sobre,cuenta){return exclusivo(async()=>{cerrar();return almacen.instalar(sobre,cuenta);});}
 async function preparar(cuenta){
  return exclusivo(async()=>{
   cerrar();const g=generacion,c=JSON.parse(JSON.stringify(cuenta));
   try{
    const p=await almacen.leer(c);
    if(g!==generacion)throw fallo();
    const local=crearRegistroSesionLocal({...deps,nuevoId,avanzarMaximo:t=>almacen.avanzar(c,p.permisoId,t)});
    servicio=local;cuentaActual=c;
    const r=await local.preparar(p.sobre,c);
    if(g!==generacion)throw fallo();
    return r;
   }catch{cerrar();throw fallo();}
  });
 }
 async function usar(fn){return exclusivo(async()=>{
  const g=generacion,local=servicio;
  if(!local)throw fallo();
  try{const r=await fn(local);if(g!==generacion)throw fallo();return r;}
  catch(e){cerrar();throw e;}
 });}
 // Bloqueo inmediato de esta instancia; otras instancias consultan la marca antes de operar.
 // Una operación ya iniciada puede acabar: no se elimina ni se reescribe su movimiento.
 async function revocar(cuenta){cerrar();return almacen.revocar(cuenta);}
 return Object.freeze({instalar,preparar,confirmar:a=>usar(s=>s.confirmar(a)),leerLocal:()=>usar(s=>s.leerLocal()),marcar:(t,o)=>usar(s=>s.marcar(t,o)),cerrar,revocar});
}
