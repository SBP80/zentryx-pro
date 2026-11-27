// Zentryx PRO - API de dispositivos de avisos V1.
// Adaptador HTTP de servidor, independiente del alojamiento. No expone el emisor.
// Se monta en /api/avisos/dispositivos/{configuracion,registrar,revocar}.
const rutas=Object.freeze({
 configuracion:"GET",registrar:"POST",revocar:"POST"
});
const maxBytes=4096;
function respuesta(status,datos,extra={}){
 return new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
}
async function cuerpo(req){
 const ct=req.headers.get("content-type")||"";
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(ct))throw new Error("tipo");
 const longitud=req.headers.get("content-length");
 if(longitud!==null&&(!/^\d+$/.test(longitud)||Number(longitud)>maxBytes))throw new Error("limite");
 if(!req.body)throw new Error("cuerpo");
 const reader=req.body.getReader(),partes=[];let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>maxBytes){await reader.cancel();throw new Error("limite");}
   partes.push(value);
  }
 }finally{reader.releaseLock();}
 const b=new Uint8Array(total);let n=0;
 for(const p of partes){b.set(p,n);n+=p.byteLength;}
 const o=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b));
 if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("cuerpo");
 return o;
}
export function crearApiDispositivos({origen,autenticar,servicio,habilitado=false}){
 const url=new URL(origen);
 if(url.protocol!=="https:"||url.origin!==origen)throw Error("Origen de API no válido.");
 if(typeof autenticar!=="function"||!Object.keys(rutas).every(k=>typeof servicio?.[k]==="function"))throw Error("API de avisos sin configurar.");
 return async function atender(req){
  const u=new URL(req.url);
  if(u.origin!==origen||u.search)return respuesta(404,{ok:false,mensaje:"Ruta no disponible."});
  const ruta=u.pathname.match(/^\/api\/avisos\/dispositivos\/(configuracion|registrar|revocar)$/)?.[1];
  if(!ruta)return respuesta(404,{ok:false,mensaje:"Ruta no disponible."});
  if(req.method!==rutas[ruta])return respuesta(405,{ok:false,mensaje:"Método no permitido."},{Allow:rutas[ruta]});
  const origin=req.headers.get("origin"),sitio=req.headers.get("sec-fetch-site");
  if((origin!==null&&origin!==origen)||(req.method==="POST"&&origin!==origen)||(sitio!==null&&!["same-origin","none"].includes(sitio)))return respuesta(403,{ok:false,mensaje:"Origen no autorizado."});
  if(habilitado!==true)return respuesta(503,{ok:false,mensaje:"Servicio de avisos pendiente de activación."});
  const cred=req.headers.get("authorization");
  if(!cred||cred.length>16384||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(cred))return respuesta(401,{ok:false,mensaje:"Necesitas iniciar sesión de forma segura."});
  try{
   const p=await autenticar(cred);
   if(p?.verificado!==true)return respuesta(401,{ok:false,mensaje:"Sesión no autorizada."});
   let datos;
   if(ruta==="configuracion"){
    datos=await servicio.configuracion(cred);
    if(datos?.usuario_id!==p.usuario_id||datos?.empresa_id!==p.empresa_id||typeof datos.habilitado!=="boolean"||typeof datos.clave_publica!=="string")return respuesta(403,{ok:false,mensaje:"Cuenta no autorizada."});
    return respuesta(200,{habilitado:datos.habilitado,usuario_id:p.usuario_id,empresa_id:p.empresa_id,clave_publica:datos.clave_publica});
   }
   let o;
   try{o=await cuerpo(req);}catch(e){return respuesta(e.message==="limite"?413:e.message==="tipo"?415:400,{ok:false,mensaje:"Solicitud no válida."});}
   if(ruta==="registrar"){
    if(Object.keys(o).length!==1||!Object.hasOwn(o,"suscripcion"))return respuesta(400,{ok:false,mensaje:"Solicitud no válida."});
    datos=await servicio.registrar(cred,{suscripcion:o.suscripcion});
    if(datos?.ok!==true||datos.usuario_id!==p.usuario_id||datos.empresa_id!==p.empresa_id)return respuesta(403,{ok:false,mensaje:"Registro no confirmado."});
    return respuesta(200,{ok:true,usuario_id:p.usuario_id,empresa_id:p.empresa_id});
   }
   if(Object.keys(o).length!==1||typeof o.endpoint!=="string")return respuesta(400,{ok:false,mensaje:"Solicitud no válida."});
   datos=await servicio.revocar(cred,{endpoint:o.endpoint});
   return datos?.ok===true?respuesta(200,{ok:true}):respuesta(403,{ok:false,mensaje:"Baja no confirmada."});
  }catch(_){
   // No devolver errores de PostgreSQL, credenciales ni direcciones de suscripción.
   return respuesta(503,{ok:false,mensaje:"No se ha podido completar la operación de avisos."});
  }
 };
}
