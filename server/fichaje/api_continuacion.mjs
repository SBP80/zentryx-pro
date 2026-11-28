// V1001 - Adaptador HTTP portátil para la continuación de una jornada.
// No publica una ruta ni crea conexiones. Los servicios inyectados verifican Auth.
// Compatible con Request/Response en servidor Node, Vercel o NAS.
export const ZX_VERSION="1001";
export const RUTA="/api/fichaje/continuacion";
const limite=1024*1024;
const respuesta=(status,datos)=>new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
const fallo=(status,codigo)=>respuesta(status,{ok:false,codigo});
const error=(status,codigo)=>Object.assign(Error(codigo),{status,codigo});
const objeto=v=>v&&typeof v==="object"&&!Array.isArray(v);
const exacto=(v,ks)=>objeto(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const idValido=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const tokenValido=v=>typeof v==="string"&&v.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
async function leerJson(req){
 const n=req.headers.get("content-length");
 if(n!==null&&(!/^\d+$/.test(n)||Number(n)>limite))throw error(413,"ZX_SOLICITUD_GRANDE");
 const lector=req.body?.getReader();
 if(!lector)throw error(400,"ZX_SOLICITUD_INVALIDA");
 const bloques=[];let total=0;
 try{
  while(true){
   const {done,value}=await lector.read();if(done)break;
   total+=value.byteLength;if(total>limite){await lector.cancel();throw error(413,"ZX_SOLICITUD_GRANDE");}
   bloques.push(value);
  }
 }finally{lector.releaseLock();}
 const bytes=new Uint8Array(total);let pos=0;
 for(const b of bloques){bytes.set(b,pos);pos+=b.byteLength;}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
 catch(_){throw error(400,"ZX_SOLICITUD_INVALIDA");}
}
const conflictos=new Set(["ZX_CONFLICTO_REMOTO","ZX_HISTORIAL_CONFLICTO","ZX_HISTORIAL_INVALIDO","ZX_JORNADA_ABIERTA","ZX_TRANSICION_INVALIDA","ZX_CIERRE_NO_CONFIRMADO","ZX_OBJETIVO_INVALIDO","ZX_PRECIO_INVALIDO","ZX_CONFLICTO_JORNADA","ZX_RELOJ_INVALIDO","ZX_FECHA_INVALIDA"]);
export function crearApiContinuacionFichaje({leer,insertar,cerrar}={}){
 if([leer,insertar,cerrar].some(f=>typeof f!=="function"))throw Error("Servicios de continuación no configurados");
 return async function atender(req){
  const url=new URL(req.url);
  if(url.pathname!==RUTA||url.search)return fallo(404,"ZX_RUTA_INVALIDA");
  if(req.method!=="POST")return fallo(405,"ZX_METODO_INVALIDO");
  const origen=req.headers.get("origin");
  if(origen!==null&&origen!==url.origin)return fallo(403,"ZX_ORIGEN_INVALIDO");
  const credencial=req.headers.get("authorization");
  if(!tokenValido(credencial))return fallo(401,"ZX_SESION_INVALIDA");
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return fallo(415,"ZX_FORMATO_INVALIDO");
  let b;
  try{b=await leerJson(req);}catch(e){return fallo(e.status===413?413:400,e.status===413?"ZX_SOLICITUD_GRANDE":"ZX_SOLICITUD_INVALIDA");}
  if(!objeto(b))return fallo(400,"ZX_SOLICITUD_INVALIDA");
  try{
   let datos;
   if(b.accion==="leer"&&exacto(b,["accion","jornada_id"])&&idValido(b.jornada_id))datos=await leer(credencial,b.jornada_id);
   else if(b.accion==="insertar"&&exacto(b,["accion","datos"])&&exacto(b.datos,["identidad","jornada_id","esperado","fichaje"])&&idValido(b.datos.jornada_id))datos=await insertar(credencial,b.datos);
   else if(b.accion==="cerrar"&&exacto(b,["accion","datos"])&&exacto(b.datos,["identidad","jornada_id","esperado","resumen","horasExtra","agenda"])&&idValido(b.datos.jornada_id))datos=await cerrar(credencial,b.datos);
   else return fallo(400,"ZX_SOLICITUD_INVALIDA");
   if(!objeto(datos))return fallo(500,"ZX_SERVICIO_NO_DISPONIBLE");
   return respuesta(200,{ok:true,datos});
  }catch(e){
   // Nunca devolver detalles SQL, tokens, trazas ni datos de otra jornada.
   if(e?.codigo==="ZX_ACCESO_DENEGADO")return fallo(403,e.codigo);
   if(["ZX_ID_INVALIDO","ZX_FICHAJE_INVALIDO"].includes(e?.codigo))return fallo(400,e.codigo);
   if(conflictos.has(e?.codigo))return fallo(409,e.codigo);
   return fallo(500,"ZX_SERVICIO_NO_DISPONIBLE");
  }
 };
}
