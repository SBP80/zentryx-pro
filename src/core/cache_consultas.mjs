// V1002 - Validar nombres de campos y proyecciones completas sin coerción.
// V1001 - Caché de resultados exactos, aislada por empresa, trabajador y revisión de permisos.
// Candidato NO conectado a los módulos. No lee ni migra cachés antiguas. No toca colas.
// El proveedor de identidad deberá comprobar la sesión y la revisión de permisos.
// No cifra los datos ni sustituye los permisos del servidor.
export const ZX_VERSION="1002";
const PREFIJO="zx_cache_consultas_v1002:";
const OPERADORES=["eq","neq","gte","lte"];
const OPCIONES=new Set(["select",...OPERADORES,"order","limit"]);
const CAMPO=/^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const campoValido=x=>typeof x==="string"&&CAMPO.test(x);
const PROHIBIDO=/^(pin(?:_hash)?|password|contrase(?:ñ|n)a|access_token|refresh_token|token|secret|api_key|service_role|authorization)$/i;
const MAX_TEXTO=4096,MAX_RESULTADO=524288;
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,codigo,mensaje){if(!ok)throw fallo(codigo,mensaje);}
const consultaNo=()=>fallo("ZX_CACHE_CONSULTA_NO_COMPATIBLE","Consulta no disponible en la caché exacta");
const identidadNo=()=>fallo("ZX_CACHE_IDENTIDAD","Sesión o permisos de caché no verificables");
function cadena(x){return typeof x==="string"&&x.length>0&&x.length<=256&&x.trim()===x;}
function identidad(s){
 if(!s||![s.usuario_id,s.empresa_id,s.session_id,s.revision_permisos].every(cadena))throw identidadNo();
 return {usuario_id:s.usuario_id,empresa_id:s.empresa_id,session_id:s.session_id,revision_permisos:s.revision_permisos};
}
const alcance=s=>[s.empresa_id,s.usuario_id,s.revision_permisos];
const misma=(a,b)=>a.session_id===b.session_id&&JSON.stringify(alcance(a))===JSON.stringify(alcance(b));
function camposSeleccion(x){
 if(typeof x!=="string"||!x.length||x.length>MAX_TEXTO)throw consultaNo();
 const cols=x.split(",").map(k=>k.trim());
 if(!cols.length||cols.some(k=>!CAMPO.test(k)||PROHIBIDO.test(k))||new Set(cols).size!==cols.length)throw consultaNo();
 return cols;
}
const escalar=x=>x===null||typeof x==="boolean"||typeof x==="number"&&Number.isFinite(x)||typeof x==="string"&&x.length<=MAX_TEXTO;
function descriptor(tabla,op,permitidas){
 if(!campoValido(tabla)||!permitidas.has(tabla)||!op||typeof op!=="object"||Array.isArray(op)||Object.keys(op).some(k=>!OPCIONES.has(k)))throw consultaNo();
 const cols=camposSeleccion(op.select),select=cols.join(",");
 if(!permitidas.get(tabla).has(select))throw consultaNo();
 const d={tabla,select};
 for(const k of OPERADORES){
  if(op[k]===undefined)continue;
  if(!Array.isArray(op[k])||op[k].length>40)throw consultaNo();
  d[k]=op[k].map(p=>{
   if(!Array.isArray(p)||p.length!==2||!campoValido(p[0])||PROHIBIDO.test(p[0])||!escalar(p[1]))throw consultaNo();
   return [p[0],p[1]];
  });
 }
 if(op.order!==undefined){
  if(!Array.isArray(op.order)||op.order.length>20)throw consultaNo();
  d.order=op.order.map(p=>{
   if(!Array.isArray(p)||p.length!==2||!campoValido(p[0])||PROHIBIDO.test(p[0])||!p[1]||typeof p[1]!=="object"||Array.isArray(p[1]))throw consultaNo();
   if(Object.keys(p[1]).some(k=>!["ascending","nullsFirst"].includes(k))||Object.values(p[1]).some(v=>typeof v!=="boolean"))throw consultaNo();
   // Conservar los valores explícitos y no inferir reglas de orden del servidor.
   const o={};for(const k of ["ascending","nullsFirst"])if(Object.hasOwn(p[1],k))o[k]=p[1][k];
   return [p[0],o];
  });
 }
 if(op.limit!==undefined){
  if(!Number.isSafeInteger(op.limit)||op.limit<1||op.limit>10000)throw consultaNo();
  d.limit=op.limit;
 }
 if(JSON.stringify(d).length>16384)throw consultaNo();
 return d;
}
function filasSeguras(filas,cols){
 if(!Array.isArray(filas)||filas.length>10000)throw consultaNo();
 for(const fila of filas){
  if(!fila||typeof fila!=="object"||Array.isArray(fila)||Object.keys(fila).length!==cols.length||cols.some(k=>!Object.hasOwn(fila,k))||Object.keys(fila).some(k=>!cols.includes(k)))throw consultaNo();
  // Solo admite columnas escalares explícitas. No guardar adjuntos o estructuras con secretos.
  if(Object.values(fila).some(v=>!escalar(v)))throw consultaNo();
 }
 return filas;
}
export function crearCacheConsultas({storage,obtenerIdentidad,tablasPermitidas,ahora=()=>Date.now(),ttlMs}={}){
 exigir(storage&&["getItem","setItem","removeItem"].every(k=>typeof storage[k]==="function")&&typeof obtenerIdentidad==="function"&&typeof ahora==="function"&&Number.isSafeInteger(ttlMs)&&ttlMs>0&&ttlMs<=30*86400000,"ZX_CACHE_CONFIG","Configuración de caché no válida");
 const permitidas=new Map();
 for(const [tabla,proyecciones] of Object.entries(tablasPermitidas||{})){
  exigir(CAMPO.test(tabla)&&Array.isArray(proyecciones)&&proyecciones.length>0,"ZX_CACHE_CONFIG","Tabla o proyección no válida");
  permitidas.set(tabla,new Set(proyecciones.map(x=>camposSeleccion(x).join(","))));
 }
 const tickets=new WeakMap();
 function actual(){return identidad(obtenerIdentidad());}
 function iniciar(tabla,op){
  const i=actual(),d=descriptor(tabla,op,permitidas),key=PREFIJO+encodeURIComponent(JSON.stringify([alcance(i),d]));
  const ticket=Object.freeze({});
  tickets.set(ticket,{i,d,key});
  return ticket;
 }
 function comprobar(ticket){
  const t=tickets.get(ticket);
  if(!t||!misma(t.i,actual()))throw identidadNo();
  return t;
 }
 function leer(ticket){
  const t=comprobar(ticket);
  let raw;
  try{raw=storage.getItem(t.key);}catch(e){return {estado:"no_verificable",data:[]};}
  if(raw===null)return {estado:"ausente",data:[]};
  try{
   const v=JSON.parse(raw);
   if(v.version!==ZX_VERSION||JSON.stringify(v.alcance)!==JSON.stringify(alcance(t.i))||JSON.stringify(v.consulta)!==JSON.stringify(t.d)||!Number.isSafeInteger(v.guardado_en))return {estado:"no_verificable",data:[]};
   const edad=ahora()-v.guardado_en;
   if(!Number.isFinite(edad)||edad<0)return {estado:"no_verificable",data:[]};
   if(edad>=ttlMs)return {estado:"caducada",data:[]};
   filasSeguras(v.data,t.d.select.split(","));
   return {estado:"disponible",data:v.data,guardado_en:v.guardado_en};
  }catch(e){return {estado:"no_verificable",data:[]};}
 }
 function guardar(ticket,resultado){
  const t=comprobar(ticket);
  if(!resultado||resultado.error!==null||resultado.offline===true||resultado.source==="cache")throw consultaNo();
  const data=filasSeguras(resultado.data,t.d.select.split(",")),guardado_en=ahora();
  exigir(Number.isSafeInteger(guardado_en)&&guardado_en>0,"ZX_CACHE_CONFIG","Reloj no válido");
  const raw=JSON.stringify({version:ZX_VERSION,alcance:alcance(t.i),consulta:t.d,guardado_en,data});
  exigir(raw.length<=MAX_RESULTADO,"ZX_CACHE_TAMANO","Resultado demasiado grande");
  try{
   storage.setItem(t.key,raw);
   if(storage.getItem(t.key)!==raw)throw Error("No se confirmó");
  }catch(e){throw fallo("ZX_CACHE_STORAGE","No se pudo confirmar la copia local");}
  return {guardado:true,guardado_en};
 }
 function eliminar(ticket){
  const t=comprobar(ticket);
  try{storage.removeItem(t.key);return storage.getItem(t.key)===null;}
  catch(e){return false;}
 }
 return Object.freeze({iniciar,leer,guardar,eliminar});
}
