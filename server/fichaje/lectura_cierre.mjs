// V1001 - Lectura de cierre autorizada, exclusivamente servidor.
// Candidato sin ruta HTTP ni despliegue. No concede permisos ni escribe datos.
// La identidad procede de Auth, nunca de un usuario o empresa enviado por el navegador.
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const idValido=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const texto=v=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=200;
const identidadValida=i=>i?.verificado===true&&UUID.test(i.usuario_id||"")&&UUID.test(i.propietario||"")&&texto(i.empresa_id);
const error=(codigo,mensaje)=>Object.assign(new Error(mensaje),{codigo});
const exigir=(ok,codigo,mensaje)=>{if(!ok)throw error(codigo,mensaje);};
const denegar=()=>error("ZX_ACCESO_DENEGADO","Jornada no disponible para esta sesión");
// Proyección fija de los campos comprobados en el esquema de Zentryx.
// Una columna futura no queda expuesta al cliente por defecto.
const camposJ=("id operacion_id usuario_id usuario nombre fecha entrada salida minutos_trabajados minutos_descanso minutos_comida horas_extra estado created_at validada_at pagada_at validada_por pagada_por minutos_objetivo minutos_extra minutos_faltantes solicitud_id tipo_ausencia minutos_justificados observacion_laboral es_festivo tipo_festivo segundos_trabajados segundos_descanso segundos_comida segundos_objetivo segundos_extra segundos_faltantes vehiculo_id vehiculo_matricula km_entrada km_salida config_copiada_en config_dia_semana config_minutos_dia config_horas_semana config_hora_entrada config_hora_salida config_margen_entrada config_margen_salida config_descanso_max config_comida_max config_jornada_max_horas config_es_dia_laborable config_vacaciones_anuales config_asuntos_propios_horas config_precio_extra config_precio_extra_nocturna config_precio_extra_festiva config_pais config_comunidad config_provincia config_localidad config_convenio config_origen").split(" ");
const camposF=("id operacion_id usuario_id tipo fecha created_at usuario nombre lat lng direccion dispositivo observaciones jornada_id tipo_detalle modificado_en modificado_por motivo_modificacion vehiculo_id vehiculo_matricula km_vehiculo").split(" ");
const camposH=("id usuario_id usuario nombre jornada_id fecha tipo minutos horas_decimal precio_hora importe estado observacion validada_usuario_at validada_admin_at pagada_at cobrada_at validada_usuario_por validada_admin_por pagada_por cobrada_por created_at updated_at").split(" ");
const camposA=("id tipo titulo descripcion fecha_inicio fecha_fin hora_inicio hora_fin usuario_id usuario cliente_id cliente vehiculo_id vehiculo estado prioridad creado_por visible_para recordatorio minutos_aviso origen origen_id created_at updated_at direccion numero portal escalera piso puerta codigo_postal poblacion provincia pais").split(" ");
function proyectar(f,campos){
 exigir(f&&typeof f==="object"&&!Array.isArray(f),"ZX_HISTORIAL_CONFLICTO","Registro de jornada no verificable");
 return Object.fromEntries(campos.filter(k=>Object.hasOwn(f,k)).map(k=>[k,f[k]]));
}
// Una sola sentencia SQL = una lectura consistente de los cuatro conjuntos.
// Convertir bigint a texto dentro de PostgreSQL, antes de parsear JSON en Node.
// No filtrar silenciosamente un registro ajeno vinculado por error a esta jornada.
const consulta=`
 WITH propia AS (
  SELECT j.* FROM public.jornadas j
  JOIN public.usuarios u ON u.id::text=j.usuario_id
  WHERE j.id=$1::bigint AND j.usuario_id=$2 AND u.empresa_id=$3
    AND u.activo IS TRUE AND lower(trim(u.estado))='activo'
 )
 SELECT
  jsonb_build_object(
   'jornada',to_jsonb(p)||jsonb_build_object('id',p.id::text,'operacion_id',p.operacion_id),
   'fichajes',coalesce((SELECT jsonb_agg(to_jsonb(f)||jsonb_build_object('id',f.id::text,'jornada_id',f.jornada_id::text,'operacion_id',f.operacion_id) ORDER BY f.created_at,f.id)
     FROM public.fichajes f WHERE f.jornada_id=p.id AND f.usuario_id=$2),'[]'::jsonb),
   'horasExtra',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.id) FROM public.horas_extra_pro h
     WHERE h.jornada_id=p.id::text AND h.usuario_id=$2),'[]'::jsonb),
   'agenda',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM public.agenda_eventos a
     WHERE a.origen='fichaje_extra' AND a.origen_id=p.id::text AND a.usuario_id=$2),'[]'::jsonb)
  ) AS lectura,
  (EXISTS(SELECT 1 FROM public.fichajes f WHERE f.jornada_id=p.id AND f.usuario_id IS DISTINCT FROM $2)
   OR EXISTS(SELECT 1 FROM public.horas_extra_pro h WHERE h.jornada_id=p.id::text AND h.usuario_id IS DISTINCT FROM $2)
   OR EXISTS(SELECT 1 FROM public.agenda_eventos a WHERE a.origen='fichaje_extra' AND a.origen_id=p.id::text AND a.usuario_id IS DISTINCT FROM $2)) AS incoherente
 FROM propia p`;
export function crearLecturaCierreFichaje({pool,autenticar}={}){
 if(typeof pool?.query!=="function"||typeof autenticar!=="function")throw Error("Lectura de Fichaje sin configurar");
 return async function leerCierre(credencial,jornada_id){
  exigir(idValido(jornada_id),"ZX_ID_INVALIDO","Identificador de jornada no válido");
  const i=await autenticar(credencial);
  if(!identidadValida(i))throw denegar();
  const original={usuario_id:i.usuario_id,empresa_id:i.empresa_id,propietario:i.propietario};
  const r=await pool.query(consulta,[jornada_id,original.usuario_id,original.empresa_id]);
  // Comprobar de nuevo autorización vigente antes de devolver información.
  const a=await autenticar(credencial);
  if(!identidadValida(a)||Object.keys(original).some(k=>a[k]!==original[k])||r.rows?.length!==1)throw denegar();
  const {lectura:l,incoherente}=r.rows[0];
  const conflicto=ok=>exigir(ok,"ZX_HISTORIAL_CONFLICTO","Historial de jornada incoherente");
  conflicto(incoherente===false&&l?.jornada?.id===jornada_id&&l.jornada.usuario_id===original.usuario_id&&Object.hasOwn(l.jornada,"operacion_id"));
  conflicto(Array.isArray(l.fichajes)&&Array.isArray(l.horasExtra)&&Array.isArray(l.agenda)&&l.horasExtra.length<=1&&l.agenda.length<=1);
  const vistos=new Set();
  for(const f of l.fichajes){
   conflicto(idValido(f.id)&&f.jornada_id===jornada_id&&f.usuario_id===original.usuario_id&&Object.hasOwn(f,"operacion_id")&&!vistos.has(f.id));
   vistos.add(f.id);
  }
  for(const h of l.horasExtra)conflicto(UUID.test(h.id||"")&&h.jornada_id===jornada_id&&h.usuario_id===original.usuario_id);
  for(const ev of l.agenda)conflicto(UUID.test(ev.id||"")&&ev.origen==="fichaje_extra"&&ev.origen_id===jornada_id&&ev.usuario_id===original.usuario_id);
  return {usuario_id:original.usuario_id,empresa_id:original.empresa_id,completo:true,moduloActivo:true,permisoFichaje:true,
   jornada:proyectar(l.jornada,camposJ),fichajes:l.fichajes.map(f=>proyectar(f,camposF)),
   horasExtra:l.horasExtra.map(h=>proyectar(h,camposH)),agenda:l.agenda.map(ev=>proyectar(ev,camposA))};
 };
}
