// Candidato de apertura atómica V1001. Sin endpoint ni permisos instalados.
// leerContexto es un adaptador privado del servidor, no datos de la petición.
// Debe leer identidad, condiciones e historial dentro de esta misma transacción.
import {planificarApertura} from "./plan_apertura_candidato_v1001.mjs";
export const ZX_VERSION="1001";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuidSesion=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const campos=Object.freeze(["config_dia_semana","config_minutos_dia","config_horas_semana","config_hora_entrada","config_hora_salida","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_jornada_max_horas","config_es_dia_laborable","config_vacaciones_anuales","config_asuntos_propios_horas","config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva","config_pais","config_comunidad","config_provincia","config_localidad","config_convenio","config_origen","config_copiada_en","usuario_id","empresa_id","operacion_id","estado","fecha","entrada","salida","created_at","es_festivo","tipo_festivo","tipo_ausencia","solicitud_id","minutos_justificados","segundos_objetivo","segundos_faltantes","minutos_objetivo","minutos_faltantes","segundos_trabajados","segundos_descanso","segundos_comida","segundos_extra","minutos_trabajados","minutos_descanso","minutos_comida","minutos_extra","horas_extra"]);
const errores=new Set(["ZX_PETICION_INVALIDA","ZX_SESION_INVALIDA","ZX_FECHA_NO_ADMITIDA","ZX_TRAMO_NOCTURNO_PENDIENTE","ZX_CONDICIONES_NO_VERIFICADAS","ZX_CONFIG_INVALIDA","ZX_OBJETIVO_CONTRADICTORIO","ZX_CALENDARIO_INVALIDO","ZX_HISTORIAL_NO_VERIFICADO","ZX_CONTINUACION_REQUIERE_CONFIRMACION","ZX_HISTORIAL_CONTRADICTORIO","ZX_OBJETIVO_CERO_REQUIERE_REVISION"]);
const fallo=(codigo,status=409)=>Object.assign(Error(codigo),{zx:codigo,status});
const respuesta=(status,codigo,data={})=>({status,body:{version:ZX_VERSION,codigo,...data}});
const valida=r=>r&&typeof r==="object"&&!Array.isArray(r)&&Object.keys(r).sort().join(",")==="confirmar_continuacion,fecha,jornada_id,operacion_id"&&[r.jornada_id,r.operacion_id].every(x=>typeof x==="string"&&uuid.test(x))&&r.jornada_id!==r.operacion_id&&typeof r.confirmar_continuacion==="boolean"&&typeof r.fecha==="string"&&iso.test(r.fecha)&&Number.isFinite(Date.parse(r.fecha))&&new Date(r.fecha).toISOString()===r.fecha;
export function crearAperturaCandidata({verificar,conectar,leerContexto,rolAcotado=false,habilitar=false}){
 if([verificar,conectar,leerContexto].some(f=>typeof f!=="function"))throw Error("Dependencias invalidas");
 return async({token,body}={})=>{
  if(habilitar!==true)return respuesta(409,"ZX_APERTURA_DESACTIVADA");
  if(!valida(body))return respuesta(400,"ZX_PETICION_INVALIDA");
  const peticion={...body};let db,trans=false,commitIntentado=false;
  try{
   const c=await verificar(token);
   if(!uuidSesion.test(c?.sub||"")||!uuidSesion.test(c?.session_id||"")||c.role!=="authenticated"||c.is_anonymous!==false)throw fallo("ZX_SESION_INVALIDA",401);
   db=await conectar();await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE");trans=true;
   await db.query("SET LOCAL statement_timeout = '8s'");await db.query("SET LOCAL lock_timeout = '2s'");
   const rol=(await db.query("SELECT current_user AS rol")).rows;
   if(rol.length!==1||rol[0].rol!=="zx_fichaje_apertura_prueba")throw fallo("ZX_SERVIDOR_NO_VALIDO",503);
   await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:c.sub,session_id:c.session_id,role:c.role,is_anonymous:false})]);
   const ident=(await db.query("SELECT x.usuario_id::text,x.empresa_id FROM zx_identidad_privada.contexto_empresa($1::uuid) x WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev') AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb",[c.session_id])).rows;
   if(ident.length!==1||!uuid.test(ident[0].usuario_id))throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
   const p={...ident[0],entorno:"pruebas",propietario:c.sub,sesion_id:c.session_id,sesion_vigente:true,fichaje_autorizado:true};
   if((await db.query("SELECT pg_try_advisory_xact_lock(hashtextextended('zx_importar:'||$1::text,0)) AS adquirido",[p.usuario_id])).rows[0]?.adquirido!==true)throw fallo("ZX_MOVIMIENTO_EN_CURSO");
   const ctx=await leerContexto(db,{identidad:p,peticion});
   // Ningún campo de identidad del adaptador puede sustituir el contexto autorizado.
   const plan=planificarApertura({peticion,identidad:p,condiciones:ctx?.condiciones,historial:ctx?.historial,ahora:ctx?.ahora});
   if(plan.escritura_permitida!==false||Object.keys(plan.jornada).sort().join(",")!==[...campos].sort().join(","))throw fallo("ZX_PLAN_INVALIDO",503);
   // Última comprobación en la base bajo el bloqueo común: ninguna jornada abierta ni identificadores reutilizados.
   const idsLibres = rolAcotado
    ? "zx_fichaje_apertura_privada.uuids_libres($3::uuid,$4::uuid)"
    : `NOT EXISTS(SELECT 1 FROM public.jornadas WHERE operacion_id IN ($3::uuid,$4::uuid))
       AND NOT EXISTS(SELECT 1 FROM public.fichajes WHERE operacion_id IN ($3::uuid,$4::uuid))`;
   const q=await db.query(`SELECT NOT EXISTS(SELECT 1 FROM public.jornadas
    WHERE usuario_id=$1 AND empresa_id=$2 AND estado='abierta') AND (${idsLibres}) AS correcto`,
   [p.usuario_id,p.empresa_id,peticion.jornada_id,peticion.operacion_id]);
   if(q.rows[0]?.correcto!==true)throw fallo("ZX_APERTURA_REQUIERE_COTEJO");
   const nombres=(await db.query("SELECT usuario,nombre FROM public.usuarios WHERE id::text=$1 AND empresa_id=$2 AND activo AND lower(estado)='activo'",[p.usuario_id,p.empresa_id])).rows;
   if(nombres.length!==1)throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
   const j=await db.query("INSERT INTO public.jornadas("+campos.join(",")+",usuario,nombre) VALUES("+[...campos,"usuario","nombre"].map((_,i)=>"$"+(i+1)).join(",")+") RETURNING id::text",[...campos.map(k=>plan.jornada[k]),nombres[0].usuario,nombres[0].nombre]);
   if(j.rowCount!==1||!(/^[1-9]\d*$/.test(j.rows[0]?.id||"")))throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   const f=await db.query("INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre) VALUES($1,$2,$3::bigint,'entrada',$4::timestamptz,$4::timestamptz,$5::uuid,$6,$7)",[p.usuario_id,p.empresa_id,j.rows[0].id,peticion.fecha,peticion.operacion_id,nombres[0].usuario,nombres[0].nombre]);
   if(f.rowCount!==1)throw fallo("ZX_ESCRITURA_INCOMPLETA",503);
   commitIntentado=true;await db.query("COMMIT");trans=false;
   return respuesta(200,"ZX_APERTURA_GUARDADA",{guardado:true,jornada_id:peticion.jornada_id,operacion_id:peticion.operacion_id,objetivo_seg:plan.jornada.segundos_objetivo});
  }catch(e){
   if(trans&&db)try{await db.query("ROLLBACK");}catch{}
   if(commitIntentado)return respuesta(503,"ZX_CONFIRMACION_INCIERTA");
   if(e?.zx)return respuesta(e.status||409,e.zx);
   if(errores.has(e?.codigo))return respuesta(e.codigo==="ZX_SESION_INVALIDA"?401:409,e.codigo);
   if(["23505","40001","55P03","40P01"].includes(e?.code))return respuesta(409,"ZX_APERTURA_REQUIERE_COTEJO");
   if(e?.code==="42501")return respuesta(403,"ZX_ALCANCE_NO_AUTORIZADO");
   return respuesta(503,"ZX_SERVICIO_NO_DISPONIBLE");
  }finally{if(db)try{await db.end();}catch{}}
 };
}
