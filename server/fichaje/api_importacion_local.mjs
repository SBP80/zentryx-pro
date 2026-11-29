// V1001 - Adaptador HTTP de importación local; no publica una ruta.
// Lectura y escritura requieren activación explícita independiente.
// Límite conservador de 1 MiB por solicitud para el piloto.
export const ZX_VERSION="1001";
export const RUTA="/api/fichaje/importacion-local";
const MAX=1024*1024;
const conflictos=["ZX_CONFLICTO_REMOTO","ZX_CONFIRMACION_CAMBIADA","ZX_CONFIRMACION_INVALIDA","ZX_HISTORICO_NO_VERIFICADO","ZX_INSERCION_NO_CONFIRMADA","ZX_CONDICIONES_NO_VERIFICADAS","ZX_COPIAS_CONFLICTO","ZX_CALENDARIO_CONFLICTO","ZX_REDONDEO_REVISAR","ZX_IMPORTACION_REVISION"];
const invalidos=["ZX_SOLICITUD_INVALIDA","ZX_ARCHIVO_INVALIDO","ZX_COPIAS_INVALIDAS","ZX_FECHA_INVALIDA","ZX_INTERVALO_INVALIDO","ZX_INTERVALO_SIN_FICHAJES","ZX_ANTES_DEL_INICIO","ZX_EXPORTACION_FUTURA","ZX_JORNADA_INVALIDA","ZX_MOVIMIENTO_INVALIDO","ZX_CRONOLOGIA_INVALIDA","ZX_ENTRADA_INVALIDA","ZX_FESTIVO_INVALIDO","ZX_FESTIVO_CONFLICTO"];
export function validarSolicitudImportacion(b){
 const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
 const exacto=(x,k)=>obj(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
 const fecha=f=>typeof f==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(f)&&Number.isFinite(Date.parse(f+"T12:00:00Z"))&&new Date(f+"T12:00:00Z").toISOString().slice(0,10)===f;
 if(!exacto(b,["accion","datos"]))return false;
 const d=b.datos;
 if(!obj(d)||!Array.isArray(d.copias)||!d.copias.length||d.copias.length>30||d.copias.some(x=>typeof x!=="string"||!x.length)||d.copias.reduce((n,x)=>n+x.length,0)>MAX)return false;
 if(b.accion==="revisar")return exacto(d,["copias","desde","hasta"])&&fecha(d.desde)&&fecha(d.hasta)&&d.desde<=d.hasta&&Date.parse(d.hasta)-Date.parse(d.desde)<=30*86400000;
 if(b.accion==="importar")return exacto(d,["copias","fecha","esperado"])&&fecha(d.fecha)&&obj(d.esperado)&&d.esperado.fecha===d.fecha&&d.esperado.accion==="preparar"&&Array.isArray(d.esperado.motivos)&&!d.esperado.motivos.length&&Array.isArray(d.esperado.jornadas)&&d.esperado.jornadas.length>0&&d.esperado.jornadas.length<=32;
 return false;
}
export function clasificarErrorImportacion(c){
 if(c==="ZX_ACCESO_DENEGADO")return [403,c];
 if(c==="ZX_RESULTADO_INCIERTO")return [409,c];
 if(conflictos.includes(c))return [409,c];
 if(invalidos.includes(c))return [400,c];
 return [500,"ZX_SERVICIO_NO_DISPONIBLE"];
}
async function leerJson(req){
 const error=(status,codigo)=>Object.assign(Error(codigo),{status,codigo});
 const len=req.headers.get("content-length");
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX))throw error(413,"ZX_SOLICITUD_GRANDE");
 const reader=req.body?.getReader();
 if(!reader)throw error(400,"ZX_SOLICITUD_INVALIDA");
 const chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX){try{await reader.cancel()}catch(_){}throw error(413,"ZX_SOLICITUD_GRANDE");}chunks.push(value);}}
 finally{reader.releaseLock();}
 if(len!==null&&Number(len)!==total)throw error(400,"ZX_SOLICITUD_INVALIDA");
 const bytes=new Uint8Array(total);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.byteLength;}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch(_){throw error(400,"ZX_SOLICITUD_INVALIDA");}
}
export function crearApiImportacionLocal({revisionActiva=false,importacionActiva=false,revisar,importar}={}){
 if(importacionActiva===true&&revisionActiva!==true)throw Error("La importación requiere revisión habilitada");
 if(revisionActiva===true&&typeof revisar!=="function"||importacionActiva===true&&typeof importar!=="function")throw Error("Servicios no configurados");
 const respuesta=(status,datos)=>new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
 const fallo=(status,codigo)=>respuesta(status,{ok:false,codigo});
 return async function atender(req){
  const u=new URL(req.url);
  if(u.pathname!==RUTA||u.search)return fallo(404,"ZX_RUTA_INVALIDA");
  if(req.method!=="POST")return fallo(405,"ZX_METODO_INVALIDO");
  const origen=req.headers.get("origin");
  if(origen!==null&&origen!==u.origin)return fallo(403,"ZX_ORIGEN_INVALIDO");
  const credencial=req.headers.get("authorization");
  if(typeof credencial!=="string"||credencial.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credencial))return fallo(401,"ZX_SESION_INVALIDA");
  if(revisionActiva!==true)return fallo(503,"ZX_IMPORTACION_DESACTIVADA");
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return fallo(415,"ZX_FORMATO_INVALIDO");
  const encoding=req.headers.get("content-encoding");
  if(encoding!==null&&encoding.toLowerCase()!=="identity")return fallo(415,"ZX_FORMATO_INVALIDO");
  let b;
  try{b=await leerJson(req);}catch(e){return fallo(e.status===413?413:400,e.status===413?"ZX_SOLICITUD_GRANDE":"ZX_SOLICITUD_INVALIDA");}
  if(!validarSolicitudImportacion(b))return fallo(400,"ZX_SOLICITUD_INVALIDA");
  if(b.accion==="importar"&&importacionActiva!==true)return fallo(503,"ZX_IMPORTACION_DESACTIVADA");
  try{
   const datos=await (b.accion==="revisar"?revisar:importar)(credencial,b.datos);
   if(!datos||typeof datos!=="object"||Array.isArray(datos))return fallo(500,"ZX_SERVICIO_NO_DISPONIBLE");
   return respuesta(200,{ok:true,datos});
  }catch(e){const [s,c]=clasificarErrorImportacion(e?.codigo);return fallo(s,c);}
 };
}
