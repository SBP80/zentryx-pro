// V1002 - Cierre explícito irreversible: no recuperar datos al restaurar la pantalla.
// V1001 - Lectura confidencial con copia exclusivamente en memoria del documento.
// No lee ni escribe localStorage, IndexedDB, Cache Storage ni colas.
// Después de recargar, cerrar o cambiar la autorización, exige lectura remota nueva.
// No sustituye a la autorización del servidor. Una revocación remota desconocida
// durante la desconexión solo puede limitarse con el plazo de autorización.
import {crearLecturaCacheada} from "./lectura_cacheada.mjs";
export const ZX_VERSION="1002";
export function crearLecturaProtegida({tabla,consulta,tablasPermitidas,obtenerAutorizacion,consultarRemoto,hayConexion,ahora=()=>Date.now(),ttlMs}={}){
 if(typeof obtenerAutorizacion!=="function"||typeof ahora!=="function")throw Error("Autorización no configurada");
 const memoria=new Map();
 let anterior=null,cerrada=false;
 const cadena=x=>typeof x==="string"&&x.length>0&&x.length<=256&&x.trim()===x;
 function autorizacion(){
  if(cerrada)return null;
  let a=null,clave=null;
  try{
   const r=obtenerAutorizacion(),t=ahora();
   if(r?.verificada===true&&[r.usuario_id,r.empresa_id,r.session_id,r.revision_permisos].every(cadena)&&
      Number.isSafeInteger(t)&&Number.isSafeInteger(r.valida_hasta)&&r.valida_hasta>t){
    a={...r};
    clave=JSON.stringify([a.usuario_id,a.empresa_id,a.session_id,a.revision_permisos,a.offline_permitido===true]);
   }
  }catch(_){}
  if(clave===null||clave!==anterior||a?.offline_permitido!==true)memoria.clear();
  anterior=clave;
  return a;
 }
 const storage={
  getItem:k=>memoria.get(k)??null,
  setItem(k,v){memoria.clear();memoria.set(k,v);},
  removeItem:k=>memoria.delete(k)
 };
 const lectura=crearLecturaCacheada({tabla,consulta,tablasPermitidas,storage,obtenerAutorizacion:autorizacion,consultarRemoto,hayConexion,ahora,ttlMs});
 // La pantalla debe llamar a cerrar() al salir, cerrar sesión o recibir pagehide.
 // Una restauración desde BFCache debe crear otra instancia y consultar online.
 function cerrar(){cerrada=true;anterior=null;memoria.clear();}
 return Object.freeze({leer:lectura.leer,cerrar});
}
