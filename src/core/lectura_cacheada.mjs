// V1001 - Adaptador de lectura para UNA consulta explícita y autorizada.
// Candidato de pruebas: no se conecta a módulos ni a la caché antigua.
// El transporte y la autorización deben proceder de un servidor autenticado.
// No deducir autorización de una ficha local, ni persistir la autorización aquí.
import {crearCacheConsultas} from "./cache_consultas.mjs";
export const ZX_VERSION="1001";
const error=(codigo,mensaje)=>Object.assign(new Error(mensaje),{codigo});
const sinDatos=(estado,codigo,mensaje)=>({estado,data:[],source:"none",error:error(codigo,mensaje)});
const identidadError=()=>sinDatos("sin_autorizacion","ZX_LECTURA_IDENTIDAD","Autorización no vigente");
function copiaFija(x){
 if(x===null||typeof x==="string"||typeof x==="boolean"||typeof x==="number"&&Number.isFinite(x))return x;
 if(Array.isArray(x))return Object.freeze(x.map(copiaFija));
 if(x&&typeof x==="object"&&Object.getPrototypeOf(x)===Object.prototype){
  return Object.freeze(Object.fromEntries(Object.entries(x).map(([k,v])=>[k,copiaFija(v)])));
 }
 throw error("ZX_LECTURA_CONFIG","Consulta no declarativa");
}
const cadena=x=>typeof x==="string"&&x.length>0&&x.length<=256&&x.trim()===x;
export function crearLecturaCacheada({tabla,consulta,storage,tablasPermitidas,obtenerAutorizacion,consultarRemoto,hayConexion,ahora=()=>Date.now(),ttlMs}={}){
 if(typeof obtenerAutorizacion!=="function"||typeof consultarRemoto!=="function"||typeof hayConexion!=="function")throw error("ZX_LECTURA_CONFIG","Adaptador incompleto");
 const fija=copiaFija(consulta);
 const denegadas=new Set();
 let vuelo=null;
 function autorizacion(){
  try{
   const a=obtenerAutorizacion(),t=ahora();
   if(a?.verificada!==true||![a.usuario_id,a.empresa_id,a.session_id,a.revision_permisos].every(cadena)||
      !Number.isSafeInteger(t)||!Number.isSafeInteger(a.valida_hasta)||a.valida_hasta<=t)return null;
   // Una nueva sesión nunca reutiliza una copia de la anterior, incluso si el rol no cambia.
   const revision=JSON.stringify([a.session_id,a.revision_permisos]);
   if(!cadena(revision))return null;
   const i={usuario_id:a.usuario_id,empresa_id:a.empresa_id,session_id:a.session_id,revision_permisos:revision};
   const clave=JSON.stringify(i);
   return {i,clave,offline:a.offline_permitido===true};
  }catch(_){return null;}
 }
 function vigente(a){const b=autorizacion();return b&&b.clave===a.clave&&!denegadas.has(a.clave)?b:null;}
 const cache=crearCacheConsultas({storage,tablasPermitidas,obtenerIdentidad:()=>autorizacion()?.i??null,ahora,ttlMs});
 function offline(a,ticket){
  const b=vigente(a);
  if(!b)return identidadError();
  if(!b.offline)return sinDatos("sin_copia","ZX_LECTURA_OFFLINE_NO_AUTORIZADA","Lectura sin conexión no autorizada");
  let c;try{c=cache.leer(ticket);}catch(_){return identidadError();}
  if(!vigente(a))return identidadError();
  if(c.estado!=="disponible")return sinDatos("sin_copia","ZX_LECTURA_SIN_COPIA","No hay una copia vigente de esta consulta");
  return {estado:"ok",data:c.data,source:"cache",offline:true,error:null,guardado_en:c.guardado_en};
 }
 async function ejecutar(a,ticket){
  let red;
  try{red=hayConexion();}catch(_){return sinDatos("error","ZX_LECTURA_RED","Estado de red no verificable");}
  if(red===false)return offline(a,ticket);
  if(red!==true)return sinDatos("error","ZX_LECTURA_RED","Estado de red no verificable");
  let r;
  // El transporte clasifica fallos de red; una excepción desconocida nunca abre la caché.
  try{r=await consultarRemoto({tabla,consulta:fija,identidad:Object.freeze({...a.i})});}
  catch(_){if(!vigente(a))return identidadError();return sinDatos("error","ZX_LECTURA_REMOTA","Consulta remota no confirmada");}
  if(!vigente(a))return identidadError();
  if(r?.estado==="denegado"){
   // Eliminar la copia exacta cuando aún existe identidad verificable.
   // Aunque el almacenamiento falle, esta instancia no vuelve a servir esa autorización.
   try{cache.eliminar(ticket);}catch(_){}
   denegadas.add(a.clave);
   return sinDatos("denegado","ZX_LECTURA_DENEGADA","Lectura no autorizada");
  }
  if(r?.estado==="sin_red")return offline(a,ticket);
  if(r?.estado!=="ok"||!Array.isArray(r.data))return sinDatos("error","ZX_LECTURA_REMOTA","Consulta remota no confirmada");
  let guardada=false;
  try{
   // El componente existente verifica la proyección y confirma el almacenamiento.
   cache.guardar(ticket,{data:r.data,error:null,offline:false,source:"backend"});
   guardada=true;
  }catch(e){
   if(!vigente(a))return identidadError();
   if(!["ZX_CACHE_STORAGE","ZX_CACHE_TAMANO"].includes(e?.codigo))
    return sinDatos("error","ZX_LECTURA_RESPUESTA","Respuesta no compatible con la consulta");
  }
  if(!vigente(a))return identidadError();
  return {estado:"ok",data:r.data,source:"backend",offline:false,error:null,cache_guardada:guardada};
 }
 function leer(){
  const a=autorizacion();
  if(!a||denegadas.has(a.clave))return Promise.resolve(identidadError());
  let ticket;
  try{ticket=cache.iniciar(tabla,fija);}catch(e){return Promise.resolve(sinDatos("error",e?.codigo||"ZX_LECTURA_CONFIG","Consulta no autorizada para la caché"));}
  if(vuelo?.clave===a.clave)return vuelo.promesa;
  const actual={clave:a.clave,promesa:null};
  actual.promesa=Promise.resolve().then(()=>ejecutar(a,ticket)).finally(()=>{if(vuelo===actual)vuelo=null;});
  vuelo=actual;
  return actual.promesa;
 }
 return Object.freeze({leer});
}
