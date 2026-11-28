// V1001 - Referencias de archivos existentes, sin acceso a red ni a almacenamiento.
// Solo transforma referencias de registros previamente autorizados por el servidor.
// La coincidencia de ruta NO concede permiso sobre el archivo.
export const ZX_VERSION="1001";
export const CONTENEDORES=Object.freeze(["usuarios","zentryx-clientes","zentryx-trabajos","zentryx-usuarios","zentryx-usuarios-docs","zentryx-usuarios-documentos"]);
const disponibles=new Set(CONTENEDORES);
const error=()=>Object.assign(new Error("Referencia de archivo no verificable"),{codigo:"ZX_ARCHIVO_REFERENCIA"});
const texto=x=>typeof x==="string"&&x.length>0&&x.length<=4096&&x.trim()===x;
function ruta(x){
 if(!texto(x)||x.length>1024||/[\\%\u0000-\u001f\u007f?#]/u.test(x))throw error();
 const p=x.split("/");
 if(p.length<2||p.some(s=>!s||s==="."||s===".."||s.trim()!==s||s.length>255))throw error();
 return x;
}
function bucket(x){if(!disponibles.has(x))throw error();return x;}
function desdeUrl(url,origen){
 if(!texto(url)||/[\\\u0000-\u0020\u007f?#]/u.test(url))throw error();
 const prefijo=origen+"/storage/v1/object/public/";
 if(!url.startsWith(prefijo))throw error();
 // Analizar el texto original: URL normaliza ciertos segmentos ".." antes de validarlos.
 const segmentos=url.slice(prefijo.length).split("/");
 const contenedor=bucket(segmentos.shift());
 let partes;
 try{partes=segmentos.map(s=>decodeURIComponent(s));}catch(_){throw error();}
 if(partes.some(s=>s.includes("/")))throw error();
 return {bucket:contenedor,path:ruta(partes.join("/"))};
}
export function crearNormalizadorArchivos({origen}={}){
 let u;
 try{u=new URL(origen);}catch(_){throw error();}
 if(u.protocol!=="https:"||u.origin!==origen||u.username||u.password)throw error();
 function normalizar(registro,{bucketEsperado}={}){
  if(!registro||typeof registro!=="object"||Array.isArray(registro))throw error();
  const esperado=bucket(bucketEsperado);
  if(registro.bucket!=null&&registro.bucket!==esperado)throw error();
  const rutas=[registro.path,registro.storage_path].filter(v=>v!=null&&v!=="").map(ruta);
  const url=registro.url==null||registro.url===""?null:desdeUrl(registro.url,origen);
  if(url){if(url.bucket!==esperado)throw error();rutas.push(url.path);}
  if(!rutas.length||rutas.some(r=>r!==rutas[0]))throw error();
  return Object.freeze({bucket:esperado,path:rutas[0]});
 }
 return Object.freeze({normalizar});
}
