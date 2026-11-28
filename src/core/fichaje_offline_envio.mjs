// V1001 - Envío ordenado de la cola local de Fichaje mediante transporte inyectado.
// No conectado a Supabase ni cargado en app.html. No modifica ni retira registros de la cola.
// La confirmación definitiva requiere el recálculo y su verificación persistente.
import {consultarJornadasLocales} from "./fichaje_offline_cola.mjs";
import {confirmarJornada,confirmarFichaje} from "./fichaje_sync_identidad.mjs";
export const ZX_VERSION="1001";
const activos=new WeakSet();
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function identidad(s){
 if(typeof s?.usuario_id!=="string"||!s.usuario_id.trim()||typeof s?.empresa_id!=="string"||!s.empresa_id.trim())throw fallo("ZX_SESION_INVALIDA","Sesión no válida para sincronizar");
 return {usuario_id:s.usuario_id,empresa_id:s.empresa_id};
}
export async function enviarFichajesLocales(backend,{transporte,obtenerIdentidad,hayConexion}){
 if(activos.has(backend))throw fallo("ZX_ENVIO_EN_CURSO","Ya hay un envío en curso");
 activos.add(backend);
 try{
  const s=identidad(obtenerIdentidad());
  const comprobar=()=>{
   const actual=identidad(obtenerIdentidad());
   if(actual.usuario_id!==s.usuario_id||actual.empresa_id!==s.empresa_id)throw fallo("ZX_SESION_CAMBIADA","La sesión cambió durante el envío");
   if(hayConexion()!==true)throw fallo("ZX_SIN_CONEXION","Sin conexión para sincronizar");
  };
  const protegido={};
  for(const metodo of ["buscarJornada","insertarJornada","buscarFichaje","insertarFichaje"]){
   if(typeof transporte?.[metodo]!=="function")throw fallo("ZX_TRANSPORTE_INVALIDO","Transporte de fichajes incompleto");
   protegido[metodo]=async(...args)=>{comprobar();const r=await transporte[metodo](...args);comprobar();return r;};
  }
  comprobar();
  const grupos=consultarJornadasLocales(backend,s);
  const recibos=[];
  // Respetar el orden de las jornadas guardadas. Si falla una, ninguna posterior se envía.
  for(const g of grupos){
   const j=await confirmarJornada(protegido,g.jornada,s.usuario_id);
   const recibo={operacion_id:g.jornada.operacion_id,jornada_id:j.id,cerrada:g.estado.cerrada,registros:[],completo:false};
   recibos.push(recibo);
   for(const d of g.datos){
    comprobar();
    const ev=d.evento;
    const payload={...d.detalles,usuario_id:s.usuario_id,tipo:ev.tipo,created_at:ev.created_at,operacion_id:ev.operacion_id};
    const r=await confirmarFichaje(protegido,payload,g.jornada,s.usuario_id);
    recibo.registros.push({operacion_id:ev.operacion_id,id:r.id,created_at:ev.created_at,recuperado:r.recuperado});
   }
   recibo.completo=true;
   // Una jornada cerrada necesita finalizar el cálculo antes de enviar otra.
   // De momento se limita a una jornada por ejecución: no falsea el cierre remoto.
   break;
  }
  return {ok:true,pendienteFinalizacion:recibos.length>0,recibos};
 }finally{activos.delete(backend);}
}
