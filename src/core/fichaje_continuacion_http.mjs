// V1002 - Permitir la cookie del acceso protegido de Vercel solo en pruebas explícitas.
// V1001 - Transporte HTTP para el controlador offline. Sin acceso a Supabase.
// No carga ni almacena credenciales. Solicita el token vigente por cada petición.
// No activar aún en app.html ni en Fichaje.
export const ZX_VERSION="1002";
const ruta="/api/fichaje/continuacion";
const fallo=(codigo,mensaje)=>Object.assign(Error(mensaje),{codigo});
const tokenValido=v=>typeof v==="string"&&v.length<=8185&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
const codigos=new Set(["ZX_SESION_INVALIDA","ZX_ACCESO_DENEGADO","ZX_ORIGEN_INVALIDO","ZX_CONFLICTO_REMOTO","ZX_HISTORIAL_CONFLICTO","ZX_HISTORIAL_INVALIDO","ZX_JORNADA_ABIERTA","ZX_TRANSICION_INVALIDA","ZX_CIERRE_NO_CONFIRMADO","ZX_OBJETIVO_INVALIDO","ZX_PRECIO_INVALIDO","ZX_CONFLICTO_JORNADA","ZX_RELOJ_INVALIDO","ZX_FECHA_INVALIDA","ZX_ID_INVALIDO","ZX_FICHAJE_INVALIDO","ZX_SOLICITUD_INVALIDA","ZX_SOLICITUD_GRANDE","ZX_SERVICIO_NO_DISPONIBLE"]);
export function crearTransporteContinuacionHttp({obtenerToken,fetchFn=globalThis.fetch,previewProtegida=false}={}){
 if(typeof obtenerToken!=="function"||typeof fetchFn!=="function"||typeof previewProtegida!=="boolean")throw Error("Transporte de Fichaje no configurado");
 async function pedir(b){
  const token=await obtenerToken();
  if(!tokenValido(token))throw fallo("ZX_SESION_INVALIDA","Sesión no válida para sincronizar");
  // Ruta fija del mismo origen; no enviar el token a destinos de terceros.
  // Una respuesta perdida conserva la cola: nunca reintentar escrituras aquí.
  let r;
  try{r=await fetchFn(ruta,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(b),credentials:previewProtegida?"same-origin":"omit",cache:"no-store",redirect:"error",mode:"same-origin"});}
  catch(_){throw fallo("ZX_RED_NO_DISPONIBLE","No se confirmó la respuesta del servidor");}
  let j;
  try{j=await r.json();}catch(_){throw fallo("ZX_RESPUESTA_INVALIDA","Respuesta de Fichaje no verificable");}
  if(!r.ok||j?.ok!==true){
   const codigo=codigos.has(j?.codigo)?j.codigo:"ZX_SERVICIO_NO_DISPONIBLE";
   throw fallo(codigo,"No se confirmó la operación de Fichaje");
  }
  if(!j.datos||typeof j.datos!=="object"||Array.isArray(j.datos))throw fallo("ZX_RESPUESTA_INVALIDA","Respuesta de Fichaje no verificable");
  return j.datos;
 }
 const leer=(jornada_id)=>pedir({accion:"leer",jornada_id});
 return Object.freeze({leerContinuacion:leer,leerCierreContinuacion:leer,insertarSiCoincide:datos=>pedir({accion:"insertar",datos}),aplicarCierreContinuacion:datos=>pedir({accion:"cerrar",datos})});
}
