-- V1002. Candidato que sustituye V1001 antes de instalar. NO ejecutar en producción.
-- Conserva firma, tablas y columnas. Distingue responsable anterior y actor.
-- El actor procede de la identidad verificada del servidor, nunca del navegador.
-- Requiere tablas existentes, RLS y ausencia de acceso directo del navegador.
-- No concede roles ni permisos. El propietario se usa solo para la prueba aislada.
do $proteccion$
declare total integer; cerradas boolean;
begin
 select count(*)::int,coalesce(bool_and(c.relrowsecurity and not (
  has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 )),false) into total,cerradas
 from (values ('usuarios'),('config_empresa'),('vehiculos'),('usos_vehiculos'),('transferencias_vehiculos'),('vehiculos_auditoria')) t(nombre)
 join pg_namespace n on n.nspname='public'
 join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
 cross join (values ('anon'),('authenticated')) r(rol);
 if total<>12 or not cerradas then raise exception using errcode='42501',message='Tablas no protegidas o incompletas';end if;
end $proteccion$;
create schema zx_vehiculos_privado;
revoke all on schema zx_vehiculos_privado from public,anon,authenticated;
create function zx_vehiculos_privado.transferir(
 p_op uuid,p_veh uuid,p_uso uuid,p_empresa text,p_actor text,p_nuevo text,p_nombre text,p_usuario text,
 p_km numeric,p_motivo text,p_lat double precision default null,p_lng double precision default null,p_dispositivo text default null
) returns uuid language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare v public.vehiculos%rowtype;a public.usos_vehiculos%rowtype;t public.transferencias_vehiculos%rowtype;n uuid;instante timestamptz;motivo_limpio text:=btrim(p_motivo);
 actor public.usuarios%rowtype; receptor public.usuarios%rowtype; cfg public.config_empresa%rowtype;
 aud public.vehiculos_auditoria%rowtype; rol_actor text; nombre_actor text; anterior text; gestor boolean;
begin
 if p_op is null or p_veh is null or p_uso is null or nullif(btrim(p_empresa),'') is null
 or p_actor is null or p_actor !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or p_nuevo is null or p_nuevo !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or nullif(btrim(p_nombre),'') is null or nullif(motivo_limpio,'') is null
 or p_km is null or not(p_km between 0 and 2147483647 and p_km=trunc(p_km))
 or (p_lat is null)<>(p_lng is null)
 or (p_lat is not null and not(p_lat between -90 and 90 and p_lng between -180 and 180))
 then raise exception using errcode='22023',message='Datos invalidos';end if;
 select * into v from public.vehiculos where id=p_veh for update;
 if not found or v.empresa_id is distinct from p_empresa then raise exception using errcode='42501',message='Vehiculo no autorizado';end if;
 -- Bloquear permisos vigentes durante la operación, sin confiar en el cliente.
 select * into actor from public.usuarios where id=p_actor::uuid and empresa_id=p_empresa for share;
 if not found or actor.activo is distinct from true or lower(btrim(coalesce(actor.estado,'')))<>'activo'
 then raise exception using errcode='42501',message='Actor no autorizado';end if;
 select * into strict cfg from public.config_empresa where empresa_id=p_empresa for share;
 rol_actor:=lower(btrim(coalesce(actor.rol,'')));
 gestor:=rol_actor in ('administrador','gerente','supervisor','encargado','administrativo','oficina');
 if cfg.modulos->'vehiculos' is distinct from 'true'::jsonb
 or rol_actor not in ('administrador','desarrollador','developer','gerente','supervisor','encargado','administrativo','oficina','usuario','operario')
 or (rol_actor not in ('administrador','desarrollador','developer') and actor.permisos#>'{modulos,vehiculos}' is distinct from 'true'::jsonb)
 then raise exception using errcode='42501',message='Modulo no autorizado';end if;
 nombre_actor:=coalesce(nullif(btrim(actor.nombre),''),nullif(btrim(actor.usuario),''),p_actor);
 select * into t from public.transferencias_vehiculos where id=p_op;
 if found then
  if t.vehiculo_id is distinct from p_veh::text or t.empresa_id is distinct from p_empresa
  or t.uso_anterior_id is distinct from p_uso
  or t.usuario_nuevo_id is distinct from p_nuevo or t.nombre_nuevo is distinct from p_nombre
  or t.usuario_nuevo is distinct from p_usuario or t.km_transferencia is distinct from p_km
  or t.motivo is distinct from motivo_limpio or t.lat is distinct from p_lat or t.lng is distinct from p_lng
  or t.dispositivo is distinct from p_dispositivo or t.estado is distinct from 'confirmada' or t.uso_nuevo_id is null
  then raise exception using errcode='40001',message='Operacion incompatible';end if;
  select * into aud from public.vehiculos_auditoria where id=p_op;
  if not found or aud.usuario_id is distinct from p_actor or aud.vehiculo_id is distinct from p_veh::text
   or aud.accion is distinct from 'transferir_vehiculo' or aud.datos->>'empresa_id' is distinct from p_empresa
   or aud.datos->>'uso_nuevo_id' is distinct from t.uso_nuevo_id::text
   or aud.datos->>'uso_anterior_id' is distinct from p_uso::text
   or aud.datos->>'usuario_anterior_id' is distinct from t.usuario_anterior_id
   or aud.datos->>'usuario_nuevo_id' is distinct from p_nuevo
  then raise exception using errcode='40001',message='Auditoria ausente o incompatible';end if;
  return t.uso_nuevo_id;
 end if;
 anterior:=v.usuario_actual_id;
 if nullif(btrim(anterior),'') is null or (anterior is distinct from p_actor and not gestor)
 then raise exception using errcode='42501',message='Responsable no autorizado';end if;
 if anterior=p_nuevo then raise exception using errcode='22023',message='El destinatario ya es responsable';end if;
 select * into receptor from public.usuarios where id=p_nuevo::uuid and empresa_id=p_empresa for share;
 if not found or receptor.activo is distinct from true or lower(btrim(coalesce(receptor.estado,'')))<>'activo'
 or nullif(btrim(receptor.rol),'') is null or lower(btrim(receptor.rol))='invitado'
 or p_nombre is distinct from coalesce(nullif(btrim(receptor.nombre),''),nullif(btrim(receptor.usuario),''))
 or p_usuario is distinct from nullif(btrim(receptor.usuario),'')
 then raise exception using errcode='42501',message='Destinatario no autorizado';end if;
 if v.activo is distinct from true or v.en_uso is distinct from true or v.uso_actual_id is distinct from p_uso
 or v.estado_flota is null or v.estado_flota not in ('en_uso','pendiente_devolucion')
 then raise exception using errcode='40001',message='Estado cambiado';end if;
 select * into a from public.usos_vehiculos where id=p_uso for update;
 if not found or a.vehiculo_id is distinct from p_veh::text or a.empresa_id is distinct from p_empresa
 or a.usuario_id is distinct from anterior or a.estado not in ('en_uso','pendiente_devolucion') or a.fin_at is not null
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
 p_dispositivo,p_uso,anterior,a.nombre_usuario,false,false,p_actor);
 insert into public.transferencias_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,uso_anterior_id,uso_nuevo_id,
 usuario_anterior_id,usuario_anterior,nombre_anterior,usuario_nuevo_id,usuario_nuevo,nombre_nuevo,estado,km_transferencia,
 lat,lng,mensaje_usuario_anterior,avisar_al_liberar,aviso_liberacion_enviado,motivo,dispositivo,confirmado_por,confirmado_at)
 values(p_op,p_empresa,p_veh::text,v.matricula,p_uso,n,anterior,a.usuario,a.nombre_usuario,p_nuevo,p_usuario,p_nombre,'confirmada',
 p_km,p_lat,p_lng,'Vehículo transferido a '||p_nombre,false,false,motivo_limpio,p_dispositivo,nombre_actor,instante);
 update public.vehiculos set uso_actual_id=n,usuario_actual_id=p_nuevo,usuario_actual_nombre=p_nombre,uso_iniciado_at=instante,
 estado_flota='en_uso',km_actual=p_km::integer,en_uso=true where id=p_veh;
 -- El historial forma parte de la misma transacción; no se silencia su fallo.
 insert into public.vehiculos_auditoria(id,vehiculo_id,matricula,accion,usuario_id,usuario,fecha,datos)
 values(p_op,p_veh::text,v.matricula,'transferir_vehiculo',p_actor,nombre_actor,instante,
 jsonb_build_object('empresa_id',p_empresa,'operacion_id',p_op,'motivo',motivo_limpio,
 'uso_anterior_id',p_uso,'uso_nuevo_id',n,'usuario_anterior_id',anterior,'nombre_anterior',a.nombre_usuario,
 'usuario_nuevo_id',p_nuevo,'nombre_nuevo',p_nombre,'km_transferencia',p_km));
 return n;
end$$;
revoke all on function zx_vehiculos_privado.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text) from public,anon,authenticated;
