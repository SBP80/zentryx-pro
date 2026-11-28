// V1001 - Cierre atómico de una jornada iniciada con conexión.
// Candidato de servidor sin ruta HTTP ni despliegue. Pool exclusivo de cierre.
// Comparar historial y recalcular a partir de filas persistidas, nunca confiar en importes del cliente.
import {crearLecturaCierreFichaje} from "./lectura_cierre.mjs";
import {calcularCierreConfirmado} from "../../src/core/fichaje_offline_resumen.mjs";
import {resumenVehiculo,fechasAgenda,agendaReal,verificarResumen} from "../../src/core/fichaje_offline_cierre.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const idValido=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const valido=i=>i?.verificado===true&&UUID.test(i.usuario_id||"")&&UUID.test(i.propietario||"")&&typeof i.empresa_id==="string"&&i.empresa_id.trim()===i.empresa_id&&i.empresa_id.length>0&&i.empresa_id.length<=200;
const error=(codigo,mensaje)=>Object.assign(new Error(mensaje),{codigo});
const conflicto=(ok,msg="El historial cambió; conservar pendientes")=>{if(!ok)throw error("ZX_CONFLICTO_REMOTO",msg);};
const denegar=()=>error("ZX_ACCESO_DENEGADO","Jornada no disponible para esta sesión");
function canon(x){if(Array.isArray(x))return x.map(canon);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])]));return x;}
const igual=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const camposResumen="salida estado segundos_trabajados segundos_descanso segundos_comida segundos_objetivo segundos_extra segundos_faltantes minutos_trabajados minutos_descanso minutos_comida minutos_objetivo minutos_extra minutos_faltantes horas_extra vehiculo_id vehiculo_matricula km_entrada km_salida".split(" ");
const camposExtra="minutos horas_decimal precio_hora importe tipo observacion".split(" ");
const camposExtraCrear=[...camposExtra,"usuario_id","usuario","nombre","jornada_id","fecha","estado"];
const camposAgenda="tipo titulo descripcion fecha_inicio fecha_fin hora_inicio hora_fin origen origen_id usuario_id usuario estado".split(" ");
async function insertar(c,tabla,campos,datos){
 conflicto(Object.keys(datos).length===campos.length&&campos.every(k=>Object.hasOwn(datos,k)),"Campos de cierre no válidos");
 const r=await c.query("insert into public."+tabla+"("+campos.join(",")+") values("+campos.map((_,n)=>"$"+(n+1)).join(",")+")",campos.map(k=>datos[k]));
 conflicto(r.rowCount===1,"Inserción de cierre no confirmada");
}
async function actualizar(c,tabla,campos,datos,id,u,adicional=""){
 conflicto(Object.keys(datos).length===campos.length&&campos.every(k=>Object.hasOwn(datos,k)),"Campos de cierre no válidos");
 const r=await c.query("update public."+tabla+" set "+campos.map((k,n)=>k+"=$"+(n+1)).join(",")+" where id=$"+(campos.length+1)+" and usuario_id=$"+(campos.length+2)+adicional,[...campos.map(k=>datos[k]),id,u]);
 conflicto(r.rowCount===1,"Actualización de cierre no confirmada");
}
export function crearCierreContinuacionFichaje({pool,autenticar,zonaHoraria}={}){
 if(typeof pool?.connect!=="function"||typeof autenticar!=="function"||typeof zonaHoraria!=="string"||!zonaHoraria.trim())throw Error("Cierre de Fichaje sin configurar");
 // La zona es una configuración del servidor, no un valor de la solicitud.
 new Intl.DateTimeFormat("es-ES",{timeZone:zonaHoraria});
 return async function aplicarCierreContinuacion(credencial,p){
  const i=await autenticar(credencial);if(!valido(i))throw denegar();
  const original=Object.freeze({verificado:true,usuario_id:i.usuario_id,empresa_id:i.empresa_id,propietario:i.propietario});
  if(p?.identidad?.usuario_id!==i.usuario_id||p?.identidad?.empresa_id!==i.empresa_id)throw denegar();
  conflicto(idValido(p.jornada_id)&&p.esperado&&p.resumen&&p.horasExtra,"Solicitud de cierre incompleta");
  const id=p.jornada_id,u=i.usuario_id,esperado=JSON.parse(JSON.stringify(p.esperado)),solicitado=JSON.parse(JSON.stringify({resumen:p.resumen,horasExtra:p.horasExtra,agenda:p.agenda}));
  const c=await pool.connect();let transaccion=false;
  try{
   await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");transaccion=true;
   await c.query("select pg_advisory_xact_lock(hashtextextended('zentryx:fichaje:'||$1::text,0))",[id]);
   const leer=crearLecturaCierreFichaje({pool:c,autenticar:async()=>original});
   const l=await leer(credencial,id);
   conflicto(igual(l,esperado)&&l.jornada.estado==="abierta","Jornada cambiada o ya cerrada");
   const {resumen,plan}=calcularCierreConfirmado(l);
   const grupo={jornada:l.jornada,datos:l.fichajes.map(f=>({evento:f,detalles:f}))};
   const res={...resumen,...resumenVehiculo(grupo)},fechas=fechasAgenda(grupo,res,zonaHoraria);
   if(plan.accion==="crear")Object.assign(plan.datos,{usuario_id:u,usuario:l.jornada.usuario||"",nombre:l.jornada.nombre||"",jornada_id:id,fecha:l.jornada.fecha,estado:"pendiente"});
   const agenda=res.minutos_extra>0&&!l.agenda.length?agendaReal(grupo,res,{jornada_id:id},fechas):null;
   // El cliente puede representar el mismo instante con Z o un desplazamiento.
   // PostgreSQL comprueba la igualdad exacta, incluidos los microsegundos.
   const salida=solicitado.resumen.salida;
   conflicto(typeof salida==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(salida),"Fecha de salida no válida");
   const t=await c.query("select $1::timestamptz=$2::timestamptz and $1::timestamptz<=clock_timestamp() as valido",[salida,res.salida]);
   conflicto(t.rows?.[0]?.valido===true,"Fecha de salida distinta");
   conflicto(igual({...solicitado.resumen,salida:res.salida},res)&&igual(solicitado.horasExtra,plan)&&igual(solicitado.agenda,agenda),"El cálculo propuesto no coincide con los datos persistidos");
   // Evitar aceptar un evento previo incoherente que impediría recuperar un cierre.
   if(res.minutos_extra>0&&l.agenda.length){
    const correcto=agendaReal(grupo,res,{jornada_id:id},fechas);
    conflicto(Object.entries(correcto).every(([k,v])=>l.agenda[0][k]===v),"Agenda previa distinta del cierre esperado");
   }
   await actualizar(c,"jornadas",camposResumen,res,id,u," and estado='abierta'");
   const extra=l.horasExtra[0];
   if(plan.accion==="crear")await insertar(c,"horas_extra_pro",camposExtraCrear,plan.datos);
   if(plan.accion==="actualizar")await actualizar(c,"horas_extra_pro",camposExtra,plan.datos,extra.id,u," and estado not in ('pagada','cobrada','cobrada_trabajador')");
   if(plan.accion==="eliminar"){
    const r=await c.query("delete from public.horas_extra_pro where id=$1 and usuario_id=$2 and estado not in ('pagada','cobrada','cobrada_trabajador')",[extra.id,u]);
    conflicto(r.rowCount===1,"Retirada de horas extra no confirmada");
   }
   if(agenda)await insertar(c,"agenda_eventos",camposAgenda,agenda);
   const despues=await leer(credencial,id);
   conflicto(igual(despues.fichajes,l.fichajes),"Los movimientos cambiaron durante el cierre");
   verificarResumen(despues,res,plan,l,agenda);
   // No escribir datos laborales, permisos ni movimientos desde el cierre.
   const a=await autenticar(credencial);
   if(!valido(a)||["usuario_id","empresa_id","propietario"].some(k=>a[k]!==original[k]))throw denegar();
   await c.query("COMMIT");transaccion=false;
   return {ok:true};
  }catch(e){
   if(transaccion)await c.query("ROLLBACK");
   if(e?.code==="40001"||e?.code==="23505")throw error("ZX_CONFLICTO_REMOTO","Cierre concurrente; conservar pendientes");
   throw e;
  }finally{await c.release();}
 };
}
