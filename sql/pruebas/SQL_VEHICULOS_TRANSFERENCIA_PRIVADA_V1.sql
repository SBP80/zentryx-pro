-- V1001. SQL candidato exclusivo de pruebas. NO ejecutar en producción.
-- Requiere tablas existentes, RLS y ausencia de acceso directo del navegador.
-- No concede roles ni permisos. El propietario se usa solo para la prueba aislada.
do $proteccion$
declare total integer; cerradas boolean;
begin
 select count(*)::int,coalesce(bool_and(c.relrowsecurity and not (
  has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 )),false) into total,cerradas
 from (values ('usuarios'),('config_empresa'),('vehiculos'),('usos_vehiculos'),('transferencias_vehiculos')) t(nombre)
 join pg_namespace n on n.nspname='public'
 join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
 cross join (values ('anon'),('authenticated')) r(rol);
 if total<>10 or not cerradas then raise exception using errcode='42501',message='Tablas no protegidas o incompletas';end if;
end $proteccion$;
create schema zx_vehiculos_privado;
revoke all on schema zx_vehiculos_privado from public,anon,authenticated;
create function zx_vehiculos_privado.transferir(
 p_op uuid,p_veh uuid,p_uso uuid,p_empresa text,p_actor text,p_nuevo text,p_nombre text,p_usuario text,
 p_km numeric,p_motivo text,p_lat double precision default null,p_lng double precision default null,p_dispositivo text default null
) returns uuid language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare v public.vehiculos%rowtype;a public.usos_vehiculos%rowtype;t public.transferencias_vehiculos%rowtype;n uuid;instante timestamptz;motivo_limpio text:=btrim(p_motivo);
begin
 if p_op is null or p_veh is null or p_uso is null or nullif(btrim(p_empresa),'') is null
 or nullif(btrim(p_actor),'') is null or nullif(btrim(p_nuevo),'') is null or p_actor=p_nuevo
 or nullif(btrim(p_nombre),'') is null or nullif(motivo_limpio,'') is null
 or p_km is null or not(p_km between 0 and 2147483647 and p_km=trunc(p_km))
 or (p_lat is null)<>(p_lng is null)
 or (p_lat is not null and not(p_lat between -90 and 90 and p_lng between -180 and 180))
 then raise exception using errcode='22023',message='Datos invalidos';end if;
 select * into v from public.vehiculos where id=p_veh for update;
 if not found or v.empresa_id is distinct from p_empresa then raise exception using errcode='42501',message='Vehiculo no autorizado';end if;
 select * into t from public.transferencias_vehiculos where id=p_op;
 if found then
  if t.vehiculo_id is distinct from p_veh::text or t.empresa_id is distinct from p_empresa
  or t.usuario_anterior_id is distinct from p_actor or t.uso_anterior_id is distinct from p_uso
  or t.usuario_nuevo_id is distinct from p_nuevo or t.nombre_nuevo is distinct from p_nombre
  or t.usuario_nuevo is distinct from p_usuario or t.km_transferencia is distinct from p_km
  or t.motivo is distinct from motivo_limpio or t.lat is distinct from p_lat or t.lng is distinct from p_lng
  or t.dispositivo is distinct from p_dispositivo or t.estado is distinct from 'confirmada' or t.uso_nuevo_id is null
  then raise exception using errcode='40001',message='Operacion incompatible';end if;
  return t.uso_nuevo_id;
 end if;
 if v.usuario_actual_id is distinct from p_actor then raise exception using errcode='42501',message='Responsable no autorizado';end if;
 if v.activo is distinct from true or v.en_uso is distinct from true or v.uso_actual_id is distinct from p_uso
 or v.estado_flota is null or v.estado_flota not in ('en_uso','pendiente_devolucion')
 then raise exception using errcode='40001',message='Estado cambiado';end if;
 select * into a from public.usos_vehiculos where id=p_uso for update;
 if not found or a.vehiculo_id is distinct from p_veh::text or a.empresa_id is distinct from p_empresa
 or a.usuario_id is distinct from p_actor or a.estado not in ('en_uso','pendiente_devolucion') or a.fin_at is not null
 or v.km_actual is null or a.km_inicio is null or p_km<v.km_actual or p_km<a.km_inicio
 then raise exception using errcode='40001',message='Uso o kilometraje incompatible';end if;
 instante:=clock_timestamp();
 if a.inicio_at>instante then raise exception using errcode='40001',message='Fecha incompatible';end if;
 n:=gen_random_uuid();
 update public.usos_vehiculos set estado='transferido',fin_at=instante,km_fin=p_km,lat_fin=p_lat,lng_fin=p_lng,direccion_fin=null,
 motivo_fin='Transferido a '||p_nombre||' · '||motivo_limpio,dispositivo_fin=p_dispositivo,actualizado_por=p_actor where id=p_uso;
 insert into public.usos_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,usuario_id,usuario,nombre_usuario,estado,tipo_uso,
 inicio_at,km_inicio,lat_inicio,lng_inicio,motivo_inicio,dispositivo_inicio,uso_anterior_id,usuario_anterior_id,
 usuario_anterior_nombre,tomado_sin_liberacion,seguimiento_gps_activo,creado_por)
 values(n,p_empresa,p_veh::text,v.matricula,p_nuevo,p_usuario,p_nombre,'en_uso','laboral',instante,p_km,p_lat,p_lng,
 'Transferencia recibida de '||coalesce(a.nombre_usuario,v.usuario_actual_nombre,'otro trabajador')||' · '||motivo_limpio,
 p_dispositivo,p_uso,p_actor,a.nombre_usuario,false,false,p_actor);
 insert into public.transferencias_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,uso_anterior_id,uso_nuevo_id,
 usuario_anterior_id,usuario_anterior,nombre_anterior,usuario_nuevo_id,usuario_nuevo,nombre_nuevo,estado,km_transferencia,
 lat,lng,mensaje_usuario_anterior,avisar_al_liberar,aviso_liberacion_enviado,motivo,dispositivo,confirmado_por,confirmado_at)
 values(p_op,p_empresa,p_veh::text,v.matricula,p_uso,n,p_actor,a.usuario,a.nombre_usuario,p_nuevo,p_usuario,p_nombre,'confirmada',
 p_km,p_lat,p_lng,'Vehículo transferido a '||p_nombre,false,false,motivo_limpio,p_dispositivo,coalesce(a.nombre_usuario,p_actor),instante);
 update public.vehiculos set uso_actual_id=n,usuario_actual_id=p_nuevo,usuario_actual_nombre=p_nombre,uso_iniciado_at=instante,
 estado_flota='en_uso',km_actual=p_km::integer,en_uso=true where id=p_veh;
 return n;
end$$;
revoke all on function zx_vehiculos_privado.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text) from public,anon,authenticated;
