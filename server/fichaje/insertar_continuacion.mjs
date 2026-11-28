// V1001 - Inserción autorizada de una continuación, sin crear jornada ni entrada.
// Candidato exclusivamente servidor. No despliega ruta HTTP ni concede permisos.
// El pool debe usar el rol de escritura limitada; Auth usa una conexión distinta.
import {crearLecturaCierreFichaje} from "./lectura_cierre.mjs";
import {siguiente} from "../../src/core/fichaje_offline_estado.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const OP=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const idValido=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const fechaValida=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const texto=(v,max)=>typeof v==="string"&&v.length<=max&&!v.includes("\u0000");
const valido=i=>i?.verificado===true&&UUID.test(i.usuario_id||"")&&UUID.test(i.propietario||"")&&texto(i.empresa_id,200)&&i.empresa_id.trim()===i.empresa_id&&i.empresa_id!=="";
const error=(codigo,mensaje)=>Object.assign(new Error(mensaje),{codigo});
const exigir=(ok,codigo,mensaje)=>{if(!ok)throw error(codigo,mensaje);};
const conflicto=(ok,mensaje="El historial cambió; conservar pendientes")=>exigir(ok,"ZX_CONFLICTO_REMOTO",mensaje);
const denegar=()=>error("ZX_ACCESO_DENEGADO","Jornada no disponible para esta sesión");
const campos=["operacion_id","jornada_id","usuario_id","tipo","created_at","usuario","nombre","lat","lng","direccion","dispositivo","vehiculo_id","vehiculo_matricula","km_vehiculo"];
function canon(x){if(Array.isArray(x))return x.map(canon);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])]));return x;}
const iguales=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
function preparar(p,i){
 const f=p?.fichaje;
 exigir(idValido(p?.jornada_id)&&f&&typeof f==="object"&&!Array.isArray(f)&&Object.keys(f).every(k=>campos.includes(k)),"ZX_FICHAJE_INVALIDO","Movimiento no válido");
 if(p.identidad?.usuario_id!==i.usuario_id||p.identidad?.empresa_id!==i.empresa_id||f.usuario_id!==i.usuario_id||f.jornada_id!==p.jornada_id)throw denegar();
 exigir(OP.test(f.operacion_id||"")&&["inicio_descanso","fin_descanso","inicio_comida","fin_comida","salida"].includes(f.tipo)&&fechaValida(f.created_at),"ZX_FICHAJE_INVALIDO","Movimiento o fecha no válido");
 for(const [k,max] of [["usuario",200],["nombre",200],["direccion",2000],["dispositivo",500],["vehiculo_matricula",80]])exigir(f[k]==null||texto(f[k],max),"ZX_FICHAJE_INVALIDO","Dato no válido");
 const geo=f.lat==null&&f.lng==null||typeof f.lat==="number"&&typeof f.lng==="number"&&Number.isFinite(f.lat)&&Number.isFinite(f.lng)&&Math.abs(f.lat)<=90&&Math.abs(f.lng)<=180;
 exigir(geo,"ZX_FICHAJE_INVALIDO","Ubicación no válida");
 exigir(f.vehiculo_id==null||typeof f.vehiculo_id==="string"&&UUID.test(f.vehiculo_id),"ZX_FICHAJE_INVALIDO","Vehículo no válido");
 exigir(f.km_vehiculo==null||typeof f.km_vehiculo==="number"&&Number.isFinite(f.km_vehiculo)&&f.km_vehiculo>=0,"ZX_FICHAJE_INVALIDO","Kilometraje no válido");
 exigir(f.vehiculo_id!=null||f.vehiculo_matricula==null&&f.km_vehiculo==null,"ZX_FICHAJE_INVALIDO","Datos de vehículo sin identificación");
 exigir(f.tipo==="salida"||f.vehiculo_id==null,"ZX_FICHAJE_INVALIDO","No se cambia vehículo durante una pausa");
 exigir(p.esperado&&typeof p.esperado==="object"&&!Array.isArray(p.esperado),"ZX_FICHAJE_INVALIDO","Falta historial esperado");
 return {...f};
}
function comprobarHistorial(l,f){
 conflicto(l.jornada.estado==="abierta"&&l.fichajes.length>0&&l.fichajes[0].tipo==="entrada","Jornada no abierta");
 let estado="fuera",primero=true;
 for(const ev of l.fichajes){
  conflicto(primero||estado!=="fuera","Historial ya finalizado");
  estado=siguiente(estado,ev.tipo);primero=false;
  conflicto(ev.operacion_id!==f.operacion_id,"Operación ya presente");
 }
 conflicto(estado!=="fuera","Jornada ya finalizada");
 siguiente(estado,f.tipo);
 // Los nombres son informativos; no aceptar un nombre distinto al de la jornada.
 for(const k of ["usuario","nombre"])if(Object.hasOwn(f,k)&&f[k]!=null)conflicto(f[k]===(l.jornada[k]??""),"Datos de trabajador distintos de la jornada");
 if(f.vehiculo_id!=null){
  const vehiculo=l.jornada.vehiculo_id||l.fichajes[0].vehiculo_id||null;
  const matricula=l.jornada.vehiculo_matricula||l.fichajes[0].vehiculo_matricula||null;
  conflicto(f.vehiculo_id===vehiculo&&(matricula===null||f.vehiculo_matricula===matricula),"Vehículo distinto de la jornada");
 }
}
export function crearInsercionContinuacionFichaje({pool,autenticar}={}){
 if(typeof pool?.connect!=="function"||typeof autenticar!=="function")throw Error("Escritura de Fichaje sin configurar");
 return async function insertarSiCoincide(credencial,p){
  const i=await autenticar(credencial);if(!valido(i))throw denegar();
  const original=Object.freeze({verificado:true,usuario_id:i.usuario_id,empresa_id:i.empresa_id,propietario:i.propietario});
  const f=preparar(p,original),esperado=JSON.parse(JSON.stringify(p.esperado));
  const c=await pool.connect();let transaccion=false;
  try{
   await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");transaccion=true;
   // Todas las operaciones de escritura futuras de Fichaje deben compartir este bloqueo.
   // No requiere conceder UPDATE sobre jornadas al rol que solo inserta movimientos.
   await c.query("select pg_advisory_xact_lock(hashtextextended('zentryx:fichaje:'||$1::text,0))",[f.jornada_id]);
   const leer=crearLecturaCierreFichaje({pool:c,autenticar:async()=>original});
   const l=await leer(credencial,f.jornada_id);
   conflicto(iguales(l,esperado));
   comprobarHistorial(l,f);
   // Comparar timestamptz en PostgreSQL para no perder microsegundos en JavaScript.
   const orden=await c.query("select $1::timestamptz >= $2::timestamptz and $3::timestamptz = $4::timestamptz and $1::timestamptz <= clock_timestamp() as valido",[f.created_at,l.fichajes.at(-1).created_at,l.jornada.entrada,l.fichajes[0].created_at]);
   conflicto(orden.rows?.[0]?.valido===true,"Fecha de movimiento no compatible con el historial");
   const valores=campos.map(k=>f[k]??null);
   await c.query(`insert into public.fichajes(${campos.join(",")}) values(${campos.map((_,n)=>"$"+(n+1)).join(",")})`,valores);
   // Si se retira un permiso o la sesión antes de confirmar, revertir.
   const a=await autenticar(credencial);
   if(!valido(a)||["usuario_id","empresa_id","propietario"].some(k=>a[k]!==original[k]))throw denegar();
   await c.query("COMMIT");transaccion=false;
   return {ok:true};
  }catch(e){
   if(transaccion)await c.query("ROLLBACK");
   if(e?.code==="40001"||e?.code==="23505")throw error("ZX_CONFLICTO_REMOTO","Operación concurrente o repetida; conservar pendientes");
   throw e;
  }finally{await c.release();}
 };
}
