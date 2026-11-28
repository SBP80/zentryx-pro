// V1002 - Captura inmutable de identidad para detectar cambios in situ.
// V1001 - Envío de una continuación sin volver a crear la jornada.
// Transporte inyectado y no desplegado. No confirma la cola ni cierra la jornada.
// insertarSiCoincide debe comparar el historial completo y escribir en una sola
// transacción en servidor, bajo autorización real; no sustituir por un INSERT directo.
import {consultarContinuacionLocal} from "./fichaje_continuacion_cola.mjs";
import {verificarBaseAntesDeEnvio} from "./fichaje_offline_continuacion.mjs";
export const ZX_VERSION="1002";
const activos=new WeakSet();
const campos=["usuario","nombre","lat","lng","direccion","dispositivo","vehiculo_id","vehiculo_matricula","km_vehiculo"];
function fallo(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,msg){if(!ok)throw fallo("ZX_CONFLICTO_REMOTO",msg);}
function canon(x){if(Array.isArray(x))return x.map(canon);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])]));return x;}
const igual=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
function id(v){
 exigir(typeof v==="string"||typeof v==="number"&&Number.isSafeInteger(v),"Identificador remoto no exacto");
 const s=String(v);exigir(/^[1-9][0-9]*$/.test(s)&&BigInt(s)<=9223372036854775807n,"Identificador remoto no válido");return s;
}
function instante(a,b){
 if(typeof a!=="string"||typeof b!=="string"||!Number.isFinite(Date.parse(a))||Date.parse(a)!==Date.parse(b))return false;
 // No confundir instantes distintos que JS trunca al mismo milisegundo.
 const fraccion=s=>(s.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/)?.[1]||"").padEnd(6,"0").slice(0,6);
 return fraccion(a)===fraccion(b);
}
function payload(e){
 const p={operacion_id:e.operacion_id,jornada_id:id(e.jornada_id),usuario_id:e.usuario_id,tipo:e.tipo,created_at:e.created_at};
 for(const k of campos)if(Object.hasOwn(e,k))p[k]=e[k];
 return p;
}
export function reconciliarContinuacion({continuacion:g,identidad:i,lectura}){
 exigir(g&&Array.isArray(g.eventos)&&g.eventos.length>0&&Array.isArray(lectura?.fichajes),"Historial no disponible");
 const n=g.base.fichajes.length;
 exigir(lectura.fichajes.length>=n&&lectura.fichajes.length<=n+g.eventos.length,"Número de movimientos remoto distinto");
 verificarBaseAntesDeEnvio({base:g.base,identidad:i,lectura:{...lectura,fichajes:lectura.fichajes.slice(0,n)}});
 const usados=new Set(lectura.fichajes.slice(0,n).map(f=>id(f.id))),recibos=[];
 for(let k=n;k<lectura.fichajes.length;k++){
  const f=lectura.fichajes[k],p=payload(g.eventos[k-n]),fid=id(f.id);
  exigir(!usados.has(fid)&&f.operacion_id===p.operacion_id&&id(f.jornada_id)===p.jornada_id&&f.usuario_id===p.usuario_id&&f.tipo===p.tipo&&instante(f.created_at,p.created_at),"Movimiento remoto distinto del pendiente");
  for(const campo of campos)if(Object.hasOwn(p,campo))exigir(igual(f[campo],p[campo]),"Dato remoto distinto: "+campo);
  exigir(f.modificado_en==null&&f.modificado_por==null&&f.motivo_modificacion==null,"Movimiento pendiente modificado en servidor");
  usados.add(fid);recibos.push({operacion_id:p.operacion_id,id:fid,created_at:p.created_at});
 }
 return {recibos,restantes:g.eventos.length-recibos.length};
}
export async function enviarContinuacionLocal(backend,{transporte,obtenerIdentidad,hayConexion}){
 if(activos.has(backend))throw fallo("ZX_ENVIO_EN_CURSO","Ya hay un envío en curso");
 activos.add(backend);
 try{
  const s={...obtenerIdentidad()};
  const comprobar=()=>{
   const a=obtenerIdentidad();
   if(!s?.usuario_id||!s?.empresa_id||a?.usuario_id!==s.usuario_id||a?.empresa_id!==s.empresa_id)throw fallo("ZX_SESION_CAMBIADA","Sesión no válida para sincronizar");
   if(hayConexion()!==true)throw fallo("ZX_SIN_CONEXION","Sin conexión");
  };
  comprobar();
  const g=consultarContinuacionLocal(backend,s);
  if(!g)return {ok:true,recibos:[],pendienteCierre:false};
  exigir(typeof transporte?.leerContinuacion==="function"&&typeof transporte?.insertarSiCoincide==="function","Transporte incompleto");
  const sinCambios=()=>{comprobar();exigir(igual(consultarContinuacionLocal(backend,s)?.datos,g.datos),"Cambió la continuación local");};
  const leer=async()=>{sinCambios();const r=await transporte.leerContinuacion(g.jornada.id,s.usuario_id);sinCambios();return r;};
  let lectura=await leer(),r=reconciliarContinuacion({continuacion:g,identidad:s,lectura});
  while(r.restantes){
   sinCambios();
   const anterior=r.recibos.length,p=payload(g.eventos[anterior]);
   // La comparación y la inserción deben ser indivisibles en el servidor.
   await transporte.insertarSiCoincide({identidad:{...s},jornada_id:g.jornada.id,esperado:lectura,fichaje:p});
   lectura=await leer();r=reconciliarContinuacion({continuacion:g,identidad:s,lectura});
   exigir(r.recibos.length===anterior+1,"No se confirmó exactamente el siguiente movimiento");
  }
  return {ok:true,recibos:r.recibos,pendienteCierre:true,jornada_id:g.jornada.id,cerradaLocal:g.cerrada};
 }finally{activos.delete(backend);}
}
