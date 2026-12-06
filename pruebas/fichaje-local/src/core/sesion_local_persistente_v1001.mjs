// Candidato V1001. Capa obligatoria de reloj persistente para uso futuro del registro.
import {crearSesionLocal} from "./sesion_local_v1001.mjs";
import {crearRelojPersistente} from "./reloj_persistente_v1001.mjs";
export const ZX_VERSION="1001";
const fallo=()=>Object.assign(Error("ZX_SESION_LOCAL_DENEGADA"),{codigo:"ZX_SESION_LOCAL_DENEGADA"});
export function crearSesionLocalPersistente({origen,emisorId,claveEmisorSPKI,avanzarMaximo,crypto=globalThis.crypto,reloj=()=>Date.now(),limiteMs=5000}){
 if(!Number.isSafeInteger(limiteMs)||limiteMs<1||limiteMs>30000)throw fallo();
 const persistente=crearRelojPersistente({avanzarMaximo,reloj});
 const sesion=crearSesionLocal({origen,emisorId,claveEmisorSPKI,crypto,reloj});
 let generacion=0,fase="cerrada",bloqueada=false;
 function cerrar(){generacion++;fase="cerrada";sesion.cerrar();}
 function exigir(g){if(bloqueada||g!==generacion)throw fallo();}
 async function comprobar(g){
  exigir(g);
  let timer;
  try{
   await Promise.race([persistente.comprobar(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(fallo()),limiteMs);})]);
  }catch{bloqueada=true;cerrar();throw fallo();}
  finally{clearTimeout(timer);}
  exigir(g);
 }
 async function preparar(sobre,cuenta){
  cerrar();const g=generacion;fase="preparando";
  try{
   await comprobar(g);
   const opciones=await sesion.preparar(sobre,cuenta);
   await comprobar(g);
   fase="pendiente";return opciones;
  }catch{if(g===generacion)cerrar();throw fallo();}
 }
 async function confirmar(asercion){
  const g=generacion;
  if(fase!=="pendiente")throw fallo();
  fase="confirmando";
  try{
   await comprobar(g);
   await sesion.confirmar(asercion);
   await comprobar(g);
   const a=sesion.consultar();if(!a)throw fallo();
   fase="activa";return a;
  }catch{if(g===generacion)cerrar();throw fallo();}
 }
 async function consultar(){
  if(fase!=="activa")return null;
  const g=generacion;
  try{
   await comprobar(g);
   const a=sesion.consultar();
   if(!a){cerrar();return null;}
   return a;
  }catch{if(g===generacion)cerrar();return null;}
 }
 return Object.freeze({preparar,confirmar,consultar,cerrar});
}
