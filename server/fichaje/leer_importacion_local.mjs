// V1001 - Lectura privada de un día para revisar una copia local.
// No expone ruta HTTP. No escribe, ni concede permisos.
// La consulta debe ejecutarse con un rol privado que pueda ver TODAS las
// colisiones; no con políticas que oculten filas de otros propietarios.
import {instanteFichaje} from "../../src/core/fichaje_offline_estado.mjs";
export const ZX_VERSION="1001";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const valida=i=>i?.verificado===true&&UUID.test(i.usuario_id||"")&&UUID.test(i.propietario||"")&&texto(i.empresa_id);
const denegar=()=>Object.assign(Error("Lectura no disponible"),{codigo:"ZX_ACCESO_DENEGADO"});
export const Q_DIA=`
with titular as materialized (
 select u.id from public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id
 where u.id=$1::uuid and u.empresa_id=$2 and u.activo is true and lower(trim(u.estado))='activo'
 and c.modulos->'fichaje'='true'::jsonb
), limites as (
 select $3::date::timestamp at time zone 'Europe/Madrid' as desde,
 ($3::date+1)::timestamp at time zone 'Europe/Madrid' as hasta
), j as materialized (
 select x.* from public.jornadas x cross join limites l
 where x.usuario_id=$1 and (
 x.fecha=$3::date or (x.entrada<l.hasta and (x.salida>l.desde or x.salida is null))
 or (x.entrada is null and x.fecha is null)
 )
), f as materialized (
 select x.* from public.fichajes x cross join limites l
 where x.jornada_id in (select id from j)
 or (x.usuario_id=$1 and (x.created_at>=l.desde and x.created_at<l.hasta
 or (x.created_at is null and not exists(select 1 from public.jornadas k where k.id=x.jornada_id))
 or ((to_jsonb(x)->>'fecha')::timestamptz>=l.desde and (to_jsonb(x)->>'fecha')::timestamptz<l.hasta)))
), h as materialized (
 select x.* from public.horas_extra_pro x
 where x.jornada_id in (select id::text from j) or (x.usuario_id=$1 and (x.fecha=$3::date or x.fecha is null))
)
select (
 (select count(*) from titular)=1
 and (select count(*) from j)<=1000 and (select count(*) from f)<=20000 and (select count(*) from h)<=1000
 and not exists(select 1 from j where fecha is distinct from $3::date)
 and not exists(select 1 from f where usuario_id is distinct from $1 or created_at is null)
 and not exists(select 1 from h where usuario_id is distinct from $1 or fecha is distinct from $3::date)
 and not exists(select 1 from public.agenda_eventos a
 where a.origen='fichaje_extra' and
 (a.origen_id in (select id::text from j) or (a.usuario_id=$1 and a.fecha_inicio=$3::date))
 and (a.usuario_id is distinct from $1 or a.origen_id is null or not exists(select 1 from j where id::text=a.origen_id)))
 ) as completo,
 (exists(select 1 from public.jornadas x where x.operacion_id=any($4::uuid[]) and not exists(select 1 from j where j.id=x.id))
 or exists(select 1 from public.fichajes x where x.operacion_id=any($4::uuid[]) and not exists(select 1 from f where f.id=x.id))) as "colisionExterna",
 coalesce((select jsonb_agg(jsonb_build_object('id',id::text,'operacion_id',operacion_id,'usuario_id',usuario_id,'fecha',fecha,'estado',estado,'es_festivo',es_festivo,'entrada',entrada,'salida',salida,'segundos_objetivo',segundos_objetivo,'segundos_trabajados',segundos_trabajados,'segundos_descanso',segundos_descanso,'segundos_comida',segundos_comida,'segundos_extra',segundos_extra,'config_precio_extra',config_precio_extra::text,'config_precio_extra_festiva',config_precio_extra_festiva::text) order by id) from (select * from j limit 1001) q),'[]'::jsonb) as jornadas,
 coalesce((select jsonb_agg(jsonb_build_object('id',id::text,'operacion_id',operacion_id,'usuario_id',usuario_id,'jornada_id',jornada_id::text,'tipo',tipo,'created_at',created_at) order by id) from (select * from f limit 20001) q),'[]'::jsonb) as fichajes,
 coalesce((select jsonb_agg(jsonb_build_object('id',id,'usuario_id',usuario_id,'jornada_id',jornada_id,'fecha',fecha,'tipo',tipo,'estado',estado,'minutos',minutos,'precio_hora',precio_hora::text,'importe',importe::text) order by id) from (select * from h limit 1001) q),'[]'::jsonb) as "horasExtra"
`;
export function crearLecturaImportacionLocal({pool,autenticar,credencial}={}){
 if(typeof pool?.query!=="function"||typeof autenticar!=="function")throw Error("Lectura sin configurar");
 return async function leerDia({identidad,fecha,operaciones}={}){
  if(typeof fecha!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(fecha))throw denegar();
  instanteFichaje(fecha+"T12:00:00.000Z");
  if(!Array.isArray(operaciones)||!operaciones.length||operaciones.length>21000||
   operaciones.some(x=>typeof x!=="string"||!UUID.test(x))||new Set(operaciones).size!==operaciones.length)throw denegar();
  const i=await autenticar(credencial);
  if(!valida(i)||i.usuario_id!==identidad?.usuario_id||i.empresa_id!==identidad?.empresa_id)throw denegar();
  const original=Object.freeze({usuario_id:i.usuario_id,empresa_id:i.empresa_id,propietario:i.propietario});
  const r=await pool.query(Q_DIA,[original.usuario_id,original.empresa_id,fecha,operaciones]);
  const a=await autenticar(credencial);
  if(!valida(a)||Object.keys(original).some(k=>a[k]!==original[k])||r.rows?.length!==1)throw denegar();
  const q=r.rows[0],base={usuario_id:original.usuario_id,empresa_id:original.empresa_id,fecha};
  if(q?.completo!==true||typeof q.colisionExterna!=="boolean"||![q.jornadas,q.fichajes,q.horasExtra].every(Array.isArray)||
   q.jornadas.length>1000||q.fichajes.length>20000||q.horasExtra.length>1000||
   [...q.jornadas,...q.fichajes,...q.horasExtra].some(x=>!x||x.usuario_id!==original.usuario_id))
   return {...base,completo:false,colisionExterna:false,jornadas:[],fichajes:[],horasExtra:[]};
  // El indicador de colisión no revela quién posee la operación.
  if(q.colisionExterna)return {...base,completo:true,colisionExterna:true,jornadas:[],fichajes:[],horasExtra:[]};
  return {...base,completo:true,colisionExterna:false,jornadas:q.jornadas,fichajes:q.fichajes,horasExtra:q.horasExtra};
 };
}
