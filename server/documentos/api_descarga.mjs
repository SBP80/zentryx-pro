// V1001 - Candidato de descarga privada, portable entre Vercel y NAS.
// No abre conexiones ni se publica. Resolver debe autorizar cada registro con datos
// actuales del servidor; descargar debe usar un contenedor PRIVADO y credenciales limitadas.
// No usar este adaptador hasta verificar ambos proveedores y cerrar accesos antiguos.
import {crearNormalizadorArchivos,CONTENEDORES} from "../../src/core/referencia_archivo.mjs";
export const ZX_VERSION="1001";
export const RUTA="/api/documentos/descarga";
const cabeceras={"Cache-Control":"no-store, private, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; sandbox","X-Frame-Options":"DENY","Cross-Origin-Resource-Policy":"same-origin"};
const fallo=(status,codigo)=>new Response(JSON.stringify({ok:false,codigo}),{status,headers:{...cabeceras,"Content-Type":"application/json; charset=utf-8"}});
const idValido=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const tokenValido=v=>typeof v==="string"&&v.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const firma=i=>i?.verificado===true&&[i.propietario,i.usuario_id,i.empresa_id].every(texto)?JSON.stringify([i.propietario,i.usuario_id,i.empresa_id]):null;
const error=(status,codigo)=>Object.assign(Error(codigo),{status,codigo});
async function leerJson(req){
 const max=2048,n=req.headers.get("content-length");
 if(n!==null&&(!/^\d+$/.test(n)||Number(n)>max))throw error(413,"ZX_SOLICITUD_GRANDE");
 const reader=req.body?.getReader();
 if(!reader)throw error(400,"ZX_SOLICITUD_INVALIDA");
 const bloques=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw error(413,"ZX_SOLICITUD_GRANDE");}bloques.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let pos=0;for(const b of bloques){bytes.set(b,pos);pos+=b.byteLength;}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch(_){throw error(400,"ZX_SOLICITUD_INVALIDA");}
}
export function crearApiDocumentos({origenStorage,tipos,autenticar,resolver,descargar,maxBytes=4*1024*1024}={}){
 if([autenticar,resolver,descargar].some(f=>typeof f!=="function")||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>4*1024*1024)throw Error("Descarga sin configurar");
 const mapa=new Map(Object.entries(tipos||{}));
 if(!mapa.size||[...mapa].some(([k,v])=>!idValido(k)||!CONTENEDORES.includes(v)))throw Error("Tipos sin configurar");
 const normalizador=crearNormalizadorArchivos({origen:origenStorage});
 async function autorizado(credencial,peticion,identidadAnterior=null){
  const i=await autenticar(credencial),f=firma(i);
  if(!f||identidadAnterior&&f!==identidadAnterior)return null;
  const r=await resolver({identidad:Object.freeze({...i}),tipo:peticion.tipo,id:peticion.id});
  // El proveedor debe certificar el permiso por registro, no por el nombre del archivo.
  if(r?.autorizado!==true||r.id!==peticion.id||r.tipo!==peticion.tipo||r.empresa_id!==i.empresa_id)return null;
  if(!texto(r.revision))return null;
  const ref=normalizador.normalizar(r.registro,{bucketEsperado:mapa.get(peticion.tipo)});
  return {identidad:f,ref,revision:r.revision};
 }
 return async function atender(req){
  const u=new URL(req.url);
  if(u.pathname!==RUTA||u.search)return fallo(404,"ZX_RUTA_INVALIDA");
  if(req.method!=="POST")return fallo(405,"ZX_METODO_INVALIDO");
  const origen=req.headers.get("origin");
  if(origen!==null&&origen!==u.origin)return fallo(403,"ZX_ORIGEN_INVALIDO");
  const credencial=req.headers.get("authorization");
  if(!tokenValido(credencial))return fallo(401,"ZX_SESION_INVALIDA");
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return fallo(415,"ZX_FORMATO_INVALIDO");
  let b;
  try{b=await leerJson(req);}catch(e){return fallo(e.status===413?413:400,e.status===413?"ZX_SOLICITUD_GRANDE":"ZX_SOLICITUD_INVALIDA");}
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==2||!Object.hasOwn(b,"tipo")||!Object.hasOwn(b,"id")||!mapa.has(b.tipo)||!idValido(b.id))return fallo(400,"ZX_SOLICITUD_INVALIDA");
  try{
   const a=await autorizado(credencial,b);
   if(!a)return fallo(403,"ZX_ACCESO_DENEGADO");
   // El proveedor limita la lectura EN ORIGEN y confirma que el contenedor es privado.
   const archivo=await descargar({referencia:a.ref,maxBytes,signal:req.signal});
   if(archivo?.privado!==true||!(archivo.bytes instanceof Uint8Array))return fallo(503,"ZX_ARCHIVO_NO_DISPONIBLE");
   if(archivo.bytes.byteLength>maxBytes)return fallo(413,"ZX_ARCHIVO_GRANDE");
   if(req.signal.aborted)return fallo(503,"ZX_ARCHIVO_NO_DISPONIBLE");
   // Revalidar sesión, autorización, ruta y revisión antes de entregar el contenido.
   const fin=await autorizado(credencial,b,a.identidad);
   if(!fin||fin.revision!==a.revision||fin.ref.bucket!==a.ref.bucket||fin.ref.path!==a.ref.path)return fallo(403,"ZX_ACCESO_DENEGADO");
   // Descargar como binario, no interpretar contenido activo ni aceptar cabeceras del proveedor.
   return new Response(archivo.bytes.slice(),{status:200,headers:{...cabeceras,"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=\"documento.bin\"","Content-Length":String(archivo.bytes.byteLength)}});
  }catch(_){return fallo(503,"ZX_ARCHIVO_NO_DISPONIBLE");}
 };
}
