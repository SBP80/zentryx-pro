// CANDIDATO DE LABORATORIO V1001: sin endpoint ni permisos de despliegue.
import {calcularCierre} from "./calculo_cierre_candidato_v1001.mjs";
export const ZX_VERSION="1001";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const campos=["segundos_trabajados","segundos_descanso","segundos_comida","segundos_objetivo","segundos_extra","segundos_faltantes","minutos_trabajados","minutos_descanso","minutos_comida","minutos_objetivo","minutos_extra","minutos_faltantes","horas_extra"];
const respuesta=(status,codigo,data={})=>({status,body:{version:ZX_VERSION,codigo,...data}});
const fallo=(codigo,status=409)=>Object.assign(Error(codigo),{zx:codigo,status});
const codigos=new Set(["ZX_CONDICIONES_NO_VERIFICADAS","ZX_OBJETIVO_CONTRADICTORIO","ZX_OBJETIVO_CERO_REQUIERE_REVISION","ZX_EXTRA_EXISTENTE_REQUIERE_REVISION","ZX_HISTORIAL_INVALIDO","ZX_PRECISION_REQUIERE_REVISION","ZX_CIERRE_INCOMPLETO"]);
export function crearCierreCandidato({verificar,conectar,rolAcotado=false,habilitar=false}){
 if(typeof verificar!=="function"||typeof conectar!=="function")throw Error("Dependencias inválidas");
 return async({token,body}={})=>{
  if(!habilitar)return respuesta(409,"ZX_CIERRE_DESACTIVADO");
  if(!body||Object.keys(body).sort().join(",")!=="fecha,jornada_id,operacion_id,previo_id"||![body.jornada_id,body.operacion_id,body.previo_id].every(v=>typeof v==="string"&&uuid.test(v))||new Set([body.jornada_id,body.operacion_id,body.previo_id]).size!==3||typeof body.fecha!=="string"||!iso.test(body.fecha)||!Number.isFinite(Date.parse(body.fecha))||new Date(body.fecha).toISOString()!==body.fecha)return respuesta(400,"ZX_PETICION_INVALIDA");
  let db,trans=false,commitIntentado=false;
  try{
   const c=await verificar(token);
   if(!uuid.test(c?.sub||"")||!uuid.test(c?.session_id||"")||c.role!=="authenticated"||c.is_anonymous!==false)throw fallo("ZX_SESION_INVALIDA",401);
   db=await conectar();
   await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE");trans=true;
   await db.query("SET LOCAL statement_timeout = '8s'");
   await db.query("SET LOCAL lock_timeout = '2s'");
   if((await db.query("SELECT current_user AS rol")).rows[0]?.rol!=="zx_fichaje_cierre_transaccional_prueba")throw fallo("ZX_SERVIDOR_NO_VALIDO",503);
   await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:c.sub,session_id:c.session_id,role:c.role,is_anonymous:false})]);
   const ident=await db.query("SELECT x.usuario_id::text,x.empresa_id FROM zx_identidad_privada.contexto_empresa($1::uuid) x WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev') AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb",[c.session_id]);
   if(ident.rows.length!==1||!uuid.test(ident.rows[0].usuario_id))throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
   const p=ident.rows[0];
   if((await db.query("SELECT pg_try_advisory_xact_lock(hashtextextended('zx_importar:'||$1::text,0)) AS adquirido",[p.usuario_id])).rows[0]?.adquirido!==true)throw fallo("ZX_MOVIMIENTO_EN_CURSO");
   if(rolAcotado){
    const {rows:[alcance]}=await db.query("SELECT zx_fichaje_cierre_privado.lecturas_completas() AS completas");
    if(alcance?.completas!==true)throw fallo("ZX_HISTORIAL_INVALIDO");
   }
   const q=await db.query("SELECT id::text,usuario_id,empresa_id,usuario,nombre,operacion_id,estado,fecha::text,to_char(entrada AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS entrada,salida::text,es_festivo,tipo_festivo,tipo_ausencia,solicitud_id,minutos_justificados,config_origen,segundos_objetivo,config_minutos_dia,config_precio_extra::float8,config_precio_extra_festiva::float8 FROM public.jornadas WHERE operacion_id=$1::uuid AND usuario_id=$2 AND empresa_id=$3"+(rolAcotado?"":" FOR UPDATE"),[body.jornada_id,p.usuario_id,p.empresa_id]);
   if(q.rows.length!==1)throw fallo("ZX_JORNADA_NO_DISPONIBLE");
   const j=q.rows[0];
   // No repetir a ciegas si ya se cerró: debe cotejarse la operación original.
   if(j.estado!=="abierta"||j.salida!==null)throw fallo("ZX_CIERRE_REQUIERE_COTEJO");
   if(rolAcotado){
    // La política del cierre admite el bloqueo de la fila abierta. El cotejo previo conserva los reintentos.
    const bloqueo=await db.query("SELECT id FROM public.jornadas WHERE id=$1::bigint AND usuario_id=$2 AND empresa_id=$3 FOR UPDATE",[j.id,p.usuario_id,p.empresa_id]);
    if(bloqueo.rowCount!==1)throw fallo("ZX_CIERRE_REQUIERE_COTEJO");
   }
   const vigente=await db.query("SELECT $1::date=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date AND ($2::timestamptz AT TIME ZONE 'Europe/Madrid')::date=$1::date AND $2::timestamptz<=clock_timestamp() AS valido,(SELECT count(*)::int FROM public.jornadas WHERE usuario_id=$3 AND empresa_id=$4 AND estado='abierta') AS abiertas",[j.fecha,body.fecha,p.usuario_id,p.empresa_id]);
   if(vigente.rows[0]?.valido!==true||vigente.rows[0]?.abiertas!==1)throw fallo("ZX_JORNADA_NO_ADMITIDA");
   const ev=await db.query("SELECT operacion_id,tipo,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at,fecha IS NOT DISTINCT FROM created_at AS hora_coincide,usuario_id,empresa_id FROM public.fichajes WHERE jornada_id=$1::bigint AND usuario_id=$2 AND empresa_id=$3 ORDER BY created_at NULLS FIRST,id LIMIT 100",[j.id,p.usuario_id,p.empresa_id]);
   if(!ev.rows.length||ev.rows.length>=100||ev.rows.at(-1).operacion_id!==body.previo_id||ev.rows.some(e=>!e.hora_coincide))throw fallo("ZX_HISTORIAL_INVALIDO");
   const ex=await db.query("SELECT id FROM public.horas_extra_pro WHERE jornada_id_num=$1::bigint AND usuario_id=$2 AND empresa_id=$3 LIMIT 1",[j.id,p.usuario_id,p.empresa_id]);
   const eventos=ev.rows.map(e=>({...e,jornada_operacion_id:j.operacion_id}));
   eventos.push({operacion_id:body.operacion_id,tipo:"salida",created_at:body.fecha,jornada_operacion_id:j.operacion_id,usuario_id:p.usuario_id,empresa_id:p.empresa_id});
   const plan=calcularCierre({jornada:j,eventos,extraExistente:ex.rows[0]??null});
   if(rolAcotado){
    const {rows:[cotejo]}=await db.query("SELECT zx_fichaje_apertura_privada.uuids_libres($1::uuid,$1::uuid) AS libre",[body.operacion_id]);
    if(cotejo?.libre!==true)throw fallo("ZX_CIERRE_REQUIERE_COTEJO");
   }
   const a=await db.query("INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre) VALUES($1,$2,$3::bigint,'salida',$4::timestamptz,$4::timestamptz,$5::uuid,$6,$7)",[p.usuario_id,p.empresa_id,j.id,body.fecha,body.operacion_id,j.usuario,j.nombre]);
   if(a.rowCount!==1)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   const b=await db.query("UPDATE public.jornadas SET estado='cerrada',salida=$1::timestamptz,"+campos.map((k,i)=>k+"=$"+(i+2)+"::integer").join(",")+" WHERE id=$"+(campos.length+2)+"::bigint AND usuario_id=$"+(campos.length+3)+" AND empresa_id=$"+(campos.length+4)+" AND estado='abierta'",[body.fecha,...campos.map(k=>plan.datos[k]),j.id,p.usuario_id,p.empresa_id]);
   if(b.rowCount!==1)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   if(plan.extra){
    const e=plan.extra;
    const r=await db.query("INSERT INTO public.horas_extra_pro(usuario_id,empresa_id,jornada_id,fecha,tipo,minutos,horas_decimal,precio_hora,importe,estado,usuario,nombre) VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,'pendiente_trabajador',$10,$11)",[p.usuario_id,p.empresa_id,j.id,j.fecha,e.tipo,e.minutos,e.horas_decimal,e.precio_hora,e.importe,j.usuario,j.nombre]);
    if(r.rowCount!==1)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   }
   commitIntentado=true;await db.query("COMMIT");trans=false;
   return respuesta(200,"ZX_CIERRE_GUARDADO",{guardado:true,jornada_id:body.jornada_id,operacion_id:body.operacion_id,datos:plan.datos,extra:plan.extra});
  }catch(e){
   if(trans&&db)try{await db.query("ROLLBACK");}catch{}
   if(commitIntentado)return respuesta(503,"ZX_CONFIRMACION_INCIERTA");
   if(e?.zx)return respuesta(e.status||409,e.zx);
   if(codigos.has(e?.codigo))return respuesta(409,e.codigo);
   if(["23505","40001","55P03","40P01"].includes(e?.code))return respuesta(409,"ZX_CIERRE_REQUIERE_COTEJO");
   if(e?.code==="42501")return respuesta(403,"ZX_ALCANCE_NO_AUTORIZADO");
   return respuesta(503,"ZX_SERVICIO_NO_DISPONIBLE");
  }finally{if(db)try{await db.end();}catch{}}
 };
}
