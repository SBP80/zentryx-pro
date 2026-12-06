// ZX Fichaje V1002. Recuperación histórica cerrada, sin modificar la API V1001.
// Usa la cuenta de importación y condiciones ya existentes; jamás simula el reloj.
import {createHash} from "node:crypto";
import {snapshot} from "./plan_apertura_candidato_v1001.mjs";
import {calcularCierre} from "./calculo_cierre_candidato_v1001.mjs";
import {fechaLocal} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
export const ZX_VERSION="1002";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const instante=x=>typeof x==="string"&&iso.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const claves=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===k.slice().sort().join(",");
const fallo=(codigo,status=409)=>Object.assign(Error(codigo),{codigo,status});
const respuesta=(status,codigo,data={})=>({status,body:{version:ZX_VERSION,codigo,...data}});
const hora=t=>new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(t));
function validarJornada(j,ahora){
 if(!instante(ahora)||!claves(j,["id","fecha","festivo","eventos"])||!uuid.test(j.id)||typeof j.festivo!=="boolean"||typeof j.fecha!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(j.fecha)||j.fecha>=fechaLocal(ahora)||!Array.isArray(j.eventos)||j.eventos.length<2||j.eventos.length>100)throw fallo("ZX_JORNADA_INVALIDA",400);
 const ids=new Set([j.id]);let t=-Infinity;
 for(const e of j.eventos){
  if(!claves(e,["id","tipo","fecha"])||!uuid.test(e.id)||ids.has(e.id)||!["entrada","inicio_descanso","fin_descanso","inicio_comida","fin_comida","salida"].includes(e.tipo)||!instante(e.fecha)||fechaLocal(e.fecha)!==j.fecha||Date.parse(e.fecha)<=t||Date.parse(e.fecha)>Date.parse(ahora))throw fallo("ZX_HISTORIAL_INVALIDO",400);
  if(hora(e.fecha)<"06:00"||hora(e.fecha)>="22:00")throw fallo("ZX_TRAMO_NOCTURNO_PENDIENTE");
  ids.add(e.id);t=Date.parse(e.fecha);
 }
 if(j.eventos[0].tipo!=="entrada"||j.eventos.at(-1).tipo!=="salida")throw fallo("ZX_CIERRE_INCOMPLETO");
}
export function huellaJornada(j,cuenta){
 return createHash("sha256").update(JSON.stringify({version:2,entorno:"pruebas",empresa_id:cuenta.empresa_id,usuario_id:cuenta.usuario_id,jornada:{id:j.id,fecha:j.fecha,festivo:j.festivo,eventos:j.eventos.map(e=>({id:e.id,tipo:e.tipo,fecha:e.fecha}))}}),"utf8").digest("hex");
}
export function planificarRecuperacion({jornada:j,cuenta:c,condiciones:ci,ahora}){
 if(c?.entorno!=="pruebas"||c.empresa_id!=="allcalor-pruebas"||!uuid.test(c.usuario_id||""))throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
 validarJornada(j,ahora);
 const huella=huellaJornada(j,c);
 if(ci?.usuario_id!==c.usuario_id||ci.empresa_id!==c.empresa_id||ci.fecha!==j.fecha||ci.verificado!==true||ci.sin_ausencias!==true||ci.festivo!==j.festivo||!Number.isSafeInteger(ci.revision)||ci.revision<1)throw fallo("ZX_CONDICIONES_NO_VERIFICADAS");
 const evidencias=[...(ci.evidencia||"").matchAll(/(?:^|\s)ZX_SHA256_JORNADA_V2=([a-f0-9]{64})(?=\s|$)/g)];
 if(evidencias.length!==1||evidencias[0][1]!==huella)throw fallo("ZX_HUELLA_NO_CONFIRMADA");
 // Las copias históricas verificadas de entrada/salida no tenían control de
 // horario, máximo diario o tarifa nocturna configurados. Conservar esos valores,
 // sin inventar una jornada máxima ni habilitar el caso para nuevas entradas.
 const historicoSinPausas=!j.festivo&&j.eventos.length===2;
 const s=snapshot(ci.snapshot,j.fecha,{historicoSinPausas}),precio=j.festivo?s.config_precio_extra_festiva:s.config_precio_extra;
 if((!j.festivo&&(!s.config_es_dia_laborable||s.config_minutos_dia===0||ci.tipo_festivo!==null))||(j.festivo&&(typeof ci.tipo_festivo!=="string"||!ci.tipo_festivo.trim()||precio<=0))||!Number.isSafeInteger(Math.round(precio*100))||Math.abs(precio*100-Math.round(precio*100))>1e-7)throw fallo("ZX_CONFIG_INVALIDA");
 const base={...s,usuario_id:c.usuario_id,empresa_id:c.empresa_id,operacion_id:j.id,fecha:j.fecha,estado:"abierta",entrada:j.eventos[0].fecha,salida:null,created_at:j.eventos[0].fecha,config_origen:"snapshot_jornada_v1",config_copiada_en:ahora,es_festivo:j.festivo,tipo_festivo:ci.tipo_festivo,tipo_ausencia:null,solicitud_id:null,minutos_justificados:0,segundos_objetivo:j.festivo?0:s.config_minutos_dia*60};
 const eventos=j.eventos.map(e=>({operacion_id:e.id,jornada_operacion_id:j.id,usuario_id:c.usuario_id,empresa_id:c.empresa_id,tipo:e.tipo,created_at:e.fecha}));
 const cierre=calcularCierre({jornada:base,eventos});
 if(s.config_jornada_max_horas>0&&Date.parse(j.eventos.at(-1).fecha)-Date.parse(j.eventos[0].fecha)>s.config_jornada_max_horas*3600000)throw fallo("ZX_JORNADA_MAXIMA");
 // Aritmética en céntimos para coincidir exactamente con round(numeric,2) de PostgreSQL.
 const extra=cierre.extra?{...cierre.extra,importe:Number((BigInt(cierre.extra.minutos)*BigInt(Math.round(precio*100))+30n)/60n)/100}:null;
 return {version:ZX_VERSION,huella,revision:ci.revision,jornada:{...base,...cierre.datos},eventos,extra,escritura_permitida:false};
}
export function crearRecuperacionJornada({verificar,conectar,habilitarConfirmacion=false}){
 if(typeof verificar!=="function"||typeof conectar!=="function")throw fallo("ZX_CONFIG_INVALIDA");
 return async({token,body}={})=>{
  const confirma=body?.accion==="confirmar";
  if(!["revisar","confirmar"].includes(body?.accion)||!claves(body,confirma?["accion","jornada","huella","revision"]:["accion","jornada"])||!body.jornada||JSON.stringify(body.jornada).length>65536||(confirma&&(!hash.test(body.huella||"")||!Number.isSafeInteger(body.revision)||body.revision<1)))return respuesta(400,"ZX_PETICION_INVALIDA");
  if(confirma&&!habilitarConfirmacion)return respuesta(409,"ZX_CONFIRMACION_DESACTIVADA");
  const peticion=structuredClone(body);let db,trans=false,commitIntentado=false;
  try{
   const c=await verificar(token);
   if(!uuid.test(c?.sub||"")||!uuid.test(c?.session_id||"")||c.role!=="authenticated"||c.is_anonymous!==false)throw fallo("ZX_SESION_INVALIDA",401);
   db=await conectar();await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE"+(confirma?"":" READ ONLY"));trans=true;
   await db.query("SET LOCAL statement_timeout = '8s'");await db.query("SET LOCAL lock_timeout = '2s'");
   const rol=(await db.query("SELECT current_user AS rol, session_user AS login")).rows[0];
   if(rol?.rol!=="zx_fichaje_importacion_prueba"||rol.login!==rol.rol)throw fallo("ZX_SERVIDOR_NO_VALIDO",503);
   await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify(c)]);
   const id=(await db.query("SELECT u.id::text AS usuario_id,u.usuario,u.nombre,u.empresa_id FROM public.usuarios u JOIN public.config_empresa ce ON ce.empresa_id=u.empresa_id WHERE u.empresa_id='allcalor-pruebas' AND u.activo AND lower(u.estado)='activo' AND lower(u.rol) IN ('desarrollador','developer','dev') AND ce.modulos->'inicio'='true'::jsonb AND ce.modulos->'fichaje'='true'::jsonb AND ce.modulos->'horas_extra'='true'::jsonb AND zx_fichaje_privado.identidad_importacion(u.id::text)")).rows;
   if(id.length!==1||!uuid.test(id[0].usuario_id))throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
   const p={...id[0],entorno:"pruebas"};
   const ahora=(await db.query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS ahora")).rows[0]?.ahora;
   validarJornada(peticion.jornada,ahora);
   if(confirma&&(await db.query("SELECT pg_try_advisory_xact_lock(hashtextextended('zx_importar:'||$1::text,0)) AS adquirido",[p.usuario_id])).rows[0]?.adquirido!==true)throw fallo("ZX_IMPORTACION_EN_CURSO");
   const q=await db.query("SELECT usuario_id::text,empresa_id,fecha::text,revision,verificado,sin_ausencias,festivo,tipo_festivo,snapshot,evidencia FROM zx_fichaje_privado.condiciones_importacion WHERE usuario_id=$1::uuid AND empresa_id=$2 AND fecha=$3::date ORDER BY revision DESC LIMIT 1",[p.usuario_id,p.empresa_id,peticion.jornada.fecha]);
   const plan=planificarRecuperacion({jornada:peticion.jornada,cuenta:p,condiciones:q.rows[0],ahora});
   const j=plan.jornada,ids=[j.operacion_id,...plan.eventos.map(e=>e.operacion_id)];
   const conflictos=await db.query("SELECT EXISTS(SELECT 1 FROM public.jornadas WHERE usuario_id=$1 AND empresa_id=$2 AND (fecha=$3::date OR estado IS DISTINCT FROM 'cerrada' OR operacion_id=ANY($4::uuid[]) OR (entrada<$6::timestamptz AND salida>$5::timestamptz))) OR EXISTS(SELECT 1 FROM public.fichajes WHERE usuario_id=$1 AND empresa_id=$2 AND (operacion_id=ANY($4::uuid[]) OR (created_at AT TIME ZONE 'Europe/Madrid')::date=$3::date)) OR EXISTS(SELECT 1 FROM public.horas_extra_pro WHERE usuario_id=$1 AND empresa_id=$2 AND fecha=$3::date) AS conflicto",[p.usuario_id,p.empresa_id,j.fecha,ids,j.entrada,j.salida]);
   if(conflictos.rows[0]?.conflicto!==false)throw fallo("ZX_COINCIDENCIAS");
   const resultado={huella:plan.huella,revision:plan.revision,fecha:j.fecha,fichajes:plan.eventos.length,segundos_trabajados:j.segundos_trabajados,segundos_descanso:j.segundos_descanso,segundos_comida:j.segundos_comida,segundos_extra:j.segundos_extra,importe:plan.extra?.importe??0};
   if(!confirma){await db.query("ROLLBACK");trans=false;return respuesta(200,"ZX_REVISION_CORRECTA",{resultado,guardado:false});}
   if(peticion.huella!==plan.huella||peticion.revision!==plan.revision)throw fallo("ZX_CONFIRMACION_REQUERIDA");
   // Todos los nombres de columna proceden del snapshot validado y del cálculo, nunca de la petición.
   const fila={...j,usuario:p.usuario,nombre:p.nombre},cols=Object.keys(fila);
   const alta=await db.query("INSERT INTO public.jornadas("+cols.join(",")+") VALUES("+cols.map((_,i)=>"$"+(i+1)).join(",")+") RETURNING id::text",cols.map(k=>fila[k]));
   const jid=alta.rows[0]?.id;
   if(alta.rowCount!==1||!(/^[1-9]\d*$/.test(jid||"")))throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   const mov=await db.query("INSERT INTO public.fichajes(usuario_id,usuario,nombre,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id) SELECT $1,$2,$3,$4,$5::bigint,e.tipo,e.created_at,e.created_at,e.operacion_id FROM jsonb_to_recordset($6::jsonb) AS e(tipo text,created_at timestamptz,operacion_id uuid)",[p.usuario_id,p.usuario,p.nombre,p.empresa_id,jid,JSON.stringify(plan.eventos)]);
   if(mov.rowCount!==plan.eventos.length)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   if(plan.extra){
    const e=plan.extra;
    const ex=await db.query("INSERT INTO public.horas_extra_pro(usuario_id,usuario,nombre,empresa_id,jornada_id,fecha,tipo,minutos,horas_decimal,precio_hora,importe,estado) VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,'pendiente')",[p.usuario_id,p.usuario,p.nombre,p.empresa_id,jid,j.fecha,e.tipo,e.minutos,e.horas_decimal,e.precio_hora,e.importe]);
    if(ex.rowCount!==1)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   }
   commitIntentado=true;await db.query("COMMIT");trans=false;
   return respuesta(200,"ZX_IMPORTACION_GUARDADA",{resultado,guardado:true});
  }catch(e){
   if(trans&&db)try{await db.query("ROLLBACK");}catch{}
   if(commitIntentado)return respuesta(503,"ZX_CONFIRMACION_INCIERTA");
   if(typeof e?.codigo==="string"&&/^ZX_[A-Z_]+$/.test(e.codigo))return respuesta(e.status||409,e.codigo);
   if(e?.zx==="ZX_SESION_INVALIDA")return respuesta(e.status===503?503:401,"ZX_SESION_INVALIDA");
   if(["23505","40001","55P03","40P01"].includes(e?.code))return respuesta(409,"ZX_COINCIDENCIAS");
   if(e?.code==="42501")return respuesta(403,"ZX_ALCANCE_NO_AUTORIZADO");
   return respuesta(503,"ZX_SERVICIO_NO_DISPONIBLE");
  }finally{if(db)try{await db.end();}catch{}}
 };
}
