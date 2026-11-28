// V1001 - Resolución de identidad de jornada y fichaje en reintentos.
// Candidato aislado: no se carga desde app.html, no escribe cola ni accede a Supabase.
// El transporte debe aplicar permisos, buscar por operacion_id y devolver una sola fila o null.
export const ZX_VERSION="1001";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIPOS=new Set(["entrada","inicio_descanso","fin_descanso","inicio_comida","fin_comida","salida"]);
function fallo(codigo,mensaje){
  const e=new Error(mensaje);
  e.codigo=codigo;
  return e;
}
function uid(x){
  if(typeof x!=="string"||!UUID.test(x))throw fallo("ZX_OPERACION_INVALIDA","Identificador de operación no válido");
  return x.toLowerCase();
}
function texto(x){
  if(typeof x!=="string"||!x.trim())throw fallo("ZX_USUARIO_INVALIDO","Usuario no válido");
  return x;
}
function idReal(x){
  if(typeof x==="number"&&(!Number.isSafeInteger(x)||x<=0))throw fallo("ZX_ID_INVALIDO","Identificador numérico no exacto");
  if(typeof x!=="number"&&typeof x!=="string")throw fallo("ZX_ID_INVALIDO","Identificador no válido");
  const s=String(x);
  if(!/^[1-9][0-9]*$/.test(s)||BigInt(s)>9223372036854775807n)throw fallo("ZX_ID_INVALIDO","Identificador fuera de rango");
  return s;
}
function instante(x){
  const n=typeof x==="string"?Date.parse(x):NaN;
  if(!Number.isFinite(n))throw fallo("ZX_FECHA_INVALIDA","Fecha no válida");
  return n;
}
function comprobarIdentidad(fila,op,usuario){
  if(!fila||typeof fila!=="object"||Array.isArray(fila)||typeof fila.operacion_id!=="string"||fila.operacion_id.toLowerCase()!==op||fila.usuario_id!==usuario)
    throw fallo("ZX_CONFLICTO_IDENTIDAD","La operación devuelta no corresponde al usuario y registro solicitados");
  return idReal(fila.id);
}
function verificarJornada(fila,op,usuario,esperada){
  const id=comprobarIdentidad(fila,op,usuario);
  if(esperada&&(fila.fecha!==esperada.fecha||instante(fila.entrada)!==instante(esperada.entrada)))
    throw fallo("ZX_CONFLICTO_JORNADA","La jornada encontrada no coincide con la entrada original");
  return id;
}
function verificarFichaje(fila,op,usuario,payload){
  const id=comprobarIdentidad(fila,op,usuario);
  if(idReal(fila.jornada_id)!==payload.jornada_id||fila.tipo!==payload.tipo||instante(fila.created_at)!==instante(payload.created_at))
    throw fallo("ZX_CONFLICTO_FICHAJE","El fichaje encontrado no coincide con el registro original");
  return id;
}
async function recuperarOInsertar(buscar,insertar,validar,payload){
  const anterior=await buscar();
  if(anterior!==null)return {id:validar(anterior),recuperado:true};
  let fila;
  try{
    fila=await insertar(payload);
  }catch(error){
    // Solo se confirma si una nueva lectura encuentra exactamente la operación.
    const encontrada=await buscar();
    if(encontrada===null)throw error;
    return {id:validar(encontrada),recuperado:true};
  }
  if(fila===null){
    const encontrada=await buscar();
    if(encontrada===null)throw fallo("ZX_CONFIRMACION_PENDIENTE","El servidor no ha confirmado la operación");
    return {id:validar(encontrada),recuperado:true};
  }
  return {id:validar(fila),recuperado:false};
}
export async function confirmarJornada(transport,datos,usuarioActual){
  const usuario=texto(usuarioActual),op=uid(datos?.operacion_id);
  if(datos.usuario_id!==usuario||!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha)||datos.estado!=="abierta")
    throw fallo("ZX_JORNADA_INVALIDA","Jornada no válida para esta sesión");
  instante(datos.entrada);
  const payload={...datos,operacion_id:op};
  if(Object.hasOwn(payload,"id"))throw fallo("ZX_ID_LOCAL","No enviar un identificador local a una columna identity");
  return recuperarOInsertar(()=>transport.buscarJornada(op,usuario),p=>transport.insertarJornada(p),f=>verificarJornada(f,op,usuario,payload),payload);
}
export async function confirmarFichaje(transport,datos,referencia,usuarioActual){
  const usuario=texto(usuarioActual),op=uid(datos?.operacion_id);
  if(datos.usuario_id!==usuario||!TIPOS.has(datos.tipo))throw fallo("ZX_FICHAJE_INVALIDO","Fichaje no válido para esta sesión");
  instante(datos.created_at);
  if(Object.hasOwn(datos,"id")||Object.hasOwn(datos,"jornada_id"))
    throw fallo("ZX_ID_LOCAL","La jornada se resuelve antes de enviar el fichaje");
  // No se inventa una jornada ni se selecciona otra por fecha.
  const opJ=uid(referencia?.operacion_id);
  const jornada=await transport.buscarJornada(opJ,usuario);
  if(jornada===null)throw fallo("ZX_JORNADA_PENDIENTE","La jornada original todavía no está confirmada");
  const jornadaId=verificarJornada(jornada,opJ,usuario,referencia);
  const payload={...datos,operacion_id:op,jornada_id:jornadaId};
  return recuperarOInsertar(()=>transport.buscarFichaje(op,usuario),p=>transport.insertarFichaje(p),f=>verificarFichaje(f,op,usuario,payload),payload);
}
