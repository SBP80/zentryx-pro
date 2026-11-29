-- V1001, solo pruebas aisladas. Sin datos reales ni cambios persistentes.
-- Prototipo de transaccion, NO es una API ni verifica credenciales.
-- El llamador de laboratorio proporciona la identidad; solo responsable actual.
begin;
create schema zx_vehiculos_prueba;
revoke all on schema zx_vehiculos_prueba from public, anon, authenticated;
create table zx_vehiculos_prueba.transferencias_vehiculos (id uuid default gen_random_uuid() not null, empresa_id text, vehiculo_id text not null, vehiculo_matricula text, uso_anterior_id uuid, uso_nuevo_id uuid, usuario_anterior_id text, usuario_anterior text, nombre_anterior text, usuario_nuevo_id text not null, usuario_nuevo text, nombre_nuevo text, estado text default 'confirmada'::text not null, km_transferencia numeric, lat double precision, lng double precision, direccion text, mensaje_usuario_anterior text, avisar_al_liberar boolean default true not null, aviso_liberacion_enviado boolean default false not null, respuesta_usuario_anterior text, motivo text, dispositivo text, confirmado_por text, confirmado_at timestamp with time zone, created_at timestamp with time zone default now() not null);
create table zx_vehiculos_prueba.usos_vehiculos (id uuid default gen_random_uuid() not null, empresa_id text, vehiculo_id text not null, vehiculo_matricula text, usuario_id text not null, usuario text, nombre_usuario text, jornada_id text, trabajo_id text, estado text default 'en_uso'::text not null, inicio_at timestamp with time zone default now() not null, fin_at timestamp with time zone, km_inicio numeric, km_fin numeric, lat_inicio double precision, lng_inicio double precision, direccion_inicio text, lat_fin double precision, lng_fin double precision, direccion_fin text, combustible_inicio numeric, combustible_fin numeric, motivo_inicio text, motivo_fin text, observaciones text, dispositivo_inicio text, dispositivo_fin text, uso_anterior_id uuid, usuario_anterior_id text, usuario_anterior_nombre text, tomado_sin_liberacion boolean default false not null, seguimiento_gps_activo boolean default false not null, creado_por text, actualizado_por text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, tipo_uso text);
create table zx_vehiculos_prueba.vehiculos (id uuid default gen_random_uuid() not null, empresa_id text, matricula text, km_actual integer default 0, created_at timestamp with time zone default now(), en_uso boolean default false, usuario_id text, marca text, modelo text, activo boolean default true, usuario_asignado text, itv_fecha date, seguro_fecha date, proxima_revision_fecha date, proxima_revision_km integer, documento_url text, notas text, documento_nombre text, uso_actual_id uuid, usuario_actual_id text, usuario_actual_nombre text, uso_iniciado_at timestamp with time zone, estado_flota text default 'libre'::text, seguimiento_gps_habilitado boolean default false not null, updated_at timestamp with time zone default now(), seguro_compania text, seguro_poliza text, seguro_telefono_asistencia text, seguro_telefono_alternativo text, seguro_cobertura text, seguro_instrucciones text);
alter table zx_vehiculos_prueba.transferencias_vehiculos add constraint transferencias_vehiculos_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'confirmada'::text, 'rechazada'::text, 'cancelada'::text])));
alter table zx_vehiculos_prueba.transferencias_vehiculos add constraint transferencias_vehiculos_pkey PRIMARY KEY (id);
alter table zx_vehiculos_prueba.transferencias_vehiculos add constraint transferencias_vehiculos_respuesta_usuario_anterior_check CHECK (((respuesta_usuario_anterior IS NULL) OR (respuesta_usuario_anterior = ANY (ARRAY['pendiente'::text, 'volver_a_usar'::text, 'no_usar'::text, 'vehiculo_ya_asignado'::text]))));
alter table zx_vehiculos_prueba.usos_vehiculos add constraint ck_usos_vehiculos_km_validos CHECK (((km_inicio IS NULL) OR (km_fin IS NULL) OR (km_fin >= km_inicio)));
alter table zx_vehiculos_prueba.usos_vehiculos add constraint ck_usos_vehiculos_tipo_uso CHECK (((tipo_uso IS NULL) OR (tipo_uso = ANY (ARRAY['laboral'::text, 'personal'::text]))));
alter table zx_vehiculos_prueba.usos_vehiculos add constraint usos_vehiculos_estado_check CHECK ((estado = ANY (ARRAY['en_uso'::text, 'pendiente_devolucion'::text, 'transferido'::text, 'devuelto'::text, 'cancelado'::text])));
alter table zx_vehiculos_prueba.usos_vehiculos add constraint usos_vehiculos_pkey PRIMARY KEY (id);
alter table zx_vehiculos_prueba.vehiculos add constraint ck_vehiculos_estado_flota CHECK (((estado_flota IS NULL) OR (estado_flota = ANY (ARRAY['libre'::text, 'reservado'::text, 'en_uso'::text, 'pendiente_devolucion'::text, 'averia'::text, 'taller'::text, 'fuera_servicio'::text]))));
alter table zx_vehiculos_prueba.vehiculos add constraint vehiculos_pkey PRIMARY KEY (id);
create unique index ux_usos_vehiculos_vehiculo_abierto on zx_vehiculos_prueba.usos_vehiculos(vehiculo_id) where estado in ('en_uso','pendiente_devolucion');
alter table zx_vehiculos_prueba.vehiculos enable row level security;
alter table zx_vehiculos_prueba.usos_vehiculos enable row level security;
alter table zx_vehiculos_prueba.transferencias_vehiculos enable row level security;
revoke all on all tables in schema zx_vehiculos_prueba from public, anon, authenticated;
create function zx_vehiculos_prueba.set_updated_at() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$begin new.updated_at=now();return new;end$$;
create trigger trg_vehiculos_updated_at before update on zx_vehiculos_prueba.vehiculos for each row execute function zx_vehiculos_prueba.set_updated_at();
create trigger trg_usos_vehiculos_updated_at before update on zx_vehiculos_prueba.usos_vehiculos for each row execute function zx_vehiculos_prueba.set_updated_at();
create function zx_vehiculos_prueba.transferir(
 p_op uuid,p_veh uuid,p_uso uuid,p_empresa text,p_actor text,p_nuevo text,p_nombre text,p_usuario text,
 p_km numeric,p_motivo text,p_lat double precision default null,p_lng double precision default null,p_dispositivo text default null
) returns uuid language plpgsql security invoker set search_path=pg_catalog,zx_vehiculos_prueba as $$
declare v vehiculos%rowtype;a usos_vehiculos%rowtype;t transferencias_vehiculos%rowtype;n uuid;instante timestamptz;motivo_limpio text:=btrim(p_motivo);
begin
 if p_op is null or p_veh is null or p_uso is null or nullif(btrim(p_empresa),'') is null
 or nullif(btrim(p_actor),'') is null or nullif(btrim(p_nuevo),'') is null or p_actor=p_nuevo
 or nullif(btrim(p_nombre),'') is null or nullif(motivo_limpio,'') is null
 or p_km is null or not(p_km between 0 and 2147483647 and p_km=trunc(p_km))
 or (p_lat is null)<>(p_lng is null)
 or (p_lat is not null and not(p_lat between -90 and 90 and p_lng between -180 and 180))
 then raise exception using errcode='22023',message='Datos invalidos';end if;
 select * into v from vehiculos where id=p_veh for update;
 if not found or v.empresa_id is distinct from p_empresa then raise exception using errcode='42501',message='Vehiculo no autorizado';end if;
 select * into t from transferencias_vehiculos where id=p_op;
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
 select * into a from usos_vehiculos where id=p_uso for update;
 if not found or a.vehiculo_id is distinct from p_veh::text or a.empresa_id is distinct from p_empresa
 or a.usuario_id is distinct from p_actor or a.estado not in ('en_uso','pendiente_devolucion') or a.fin_at is not null
 or v.km_actual is null or a.km_inicio is null or p_km<v.km_actual or p_km<a.km_inicio
 then raise exception using errcode='40001',message='Uso o kilometraje incompatible';end if;
 instante:=clock_timestamp();
 if a.inicio_at>instante then raise exception using errcode='40001',message='Fecha incompatible';end if;
 n:=gen_random_uuid();
 update usos_vehiculos set estado='transferido',fin_at=instante,km_fin=p_km,lat_fin=p_lat,lng_fin=p_lng,direccion_fin=null,
 motivo_fin='Transferido a '||p_nombre||' · '||motivo_limpio,dispositivo_fin=p_dispositivo,actualizado_por=p_actor where id=p_uso;
 insert into usos_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,usuario_id,usuario,nombre_usuario,estado,tipo_uso,
 inicio_at,km_inicio,lat_inicio,lng_inicio,motivo_inicio,dispositivo_inicio,uso_anterior_id,usuario_anterior_id,
 usuario_anterior_nombre,tomado_sin_liberacion,seguimiento_gps_activo,creado_por)
 values(n,p_empresa,p_veh::text,v.matricula,p_nuevo,p_usuario,p_nombre,'en_uso','laboral',instante,p_km,p_lat,p_lng,
 'Transferencia recibida de '||coalesce(a.nombre_usuario,v.usuario_actual_nombre,'otro trabajador')||' · '||motivo_limpio,
 p_dispositivo,p_uso,p_actor,a.nombre_usuario,false,false,p_actor);
 insert into transferencias_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,uso_anterior_id,uso_nuevo_id,
 usuario_anterior_id,usuario_anterior,nombre_anterior,usuario_nuevo_id,usuario_nuevo,nombre_nuevo,estado,km_transferencia,
 lat,lng,mensaje_usuario_anterior,avisar_al_liberar,aviso_liberacion_enviado,motivo,dispositivo,confirmado_por,confirmado_at)
 values(p_op,p_empresa,p_veh::text,v.matricula,p_uso,n,p_actor,a.usuario,a.nombre_usuario,p_nuevo,p_usuario,p_nombre,'confirmada',
 p_km,p_lat,p_lng,'Vehículo transferido a '||p_nombre,false,false,motivo_limpio,p_dispositivo,coalesce(a.nombre_usuario,p_actor),instante);
 update vehiculos set uso_actual_id=n,usuario_actual_id=p_nuevo,usuario_actual_nombre=p_nombre,uso_iniciado_at=instante,
 estado_flota='en_uso',km_actual=p_km::integer,en_uso=true where id=p_veh;
 return n;
end$$;
create function zx_vehiculos_prueba.fallo_final() returns trigger language plpgsql security invoker set search_path=pg_catalog
 as $$begin if new.km_actual=777 then raise exception using errcode='P7001',message='Fallo simulado';end if;return new;end$$;
create trigger fallo_final before update on zx_vehiculos_prueba.vehiculos for each row execute function zx_vehiculos_prueba.fallo_final();
revoke all on all functions in schema zx_vehiculos_prueba from public, anon, authenticated;
do $$
declare v uuid:='10000000-0000-4000-8000-000000000001';a uuid:='10000000-0000-4000-8000-000000000002';
 op uuid:='10000000-0000-4000-8000-000000000003';op2 uuid:='10000000-0000-4000-8000-000000000004';n uuid;n2 uuid;antes timestamptz;
begin
 insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso)
 values(v,'e','0000ZZZ',100,a,'a','A','en_uso',true);
 insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso)
 values(a,'e',v::text,'a','usuario-a','A',90,'laboral');
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'otra','a','b','B','usuario-b',110,'entrega');raise exception 'Fallo 1';exception when insufficient_privilege then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','c','b','B','usuario-b',110,'entrega');raise exception 'Fallo 2';exception when insufficient_privilege then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',99,'entrega');raise exception 'Fallo 3';exception when serialization_failure then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',110.5,'entrega');raise exception 'Fallo 4';exception when invalid_parameter_value then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',null,'entrega');raise exception 'Fallo 5';exception when invalid_parameter_value then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',110,'entrega',91,1);raise exception 'Fallo 6';exception when invalid_parameter_value then null;end;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',777,'entrega');raise exception 'Fallo 7';exception when sqlstate 'P7001' then null;end;
 if (select count(*) from zx_vehiculos_prueba.usos_vehiculos)<>1 or (select count(*) from zx_vehiculos_prueba.transferencias_vehiculos)<>0
 or not exists(select 1 from zx_vehiculos_prueba.usos_vehiculos where id=a and estado='en_uso' and fin_at is null and km_fin is null)
 or not exists(select 1 from zx_vehiculos_prueba.vehiculos where id=v and uso_actual_id=a and km_actual=100 and usuario_actual_id='a')
 then raise exception 'Fallo 7 rollback';end if;
 n:=zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',110,'entrega');
 if not exists(select 1 from zx_vehiculos_prueba.usos_vehiculos where id=a and estado='transferido' and km_fin=110 and fin_at is not null)
 or not exists(select 1 from zx_vehiculos_prueba.usos_vehiculos where id=n and estado='en_uso' and km_inicio=110 and uso_anterior_id=a and usuario_id='b')
 or not exists(select 1 from zx_vehiculos_prueba.transferencias_vehiculos where id=op and uso_nuevo_id=n and estado='confirmada' and km_transferencia=110)
 or not exists(select 1 from zx_vehiculos_prueba.vehiculos where id=v and uso_actual_id=n and usuario_actual_id='b' and km_actual=110)
 then raise exception 'Fallo 8';end if;
 select uso_iniciado_at into antes from zx_vehiculos_prueba.vehiculos where id=v;
 if zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',110,'entrega') is distinct from n
 or (select count(*) from zx_vehiculos_prueba.usos_vehiculos)<>2 or (select count(*) from zx_vehiculos_prueba.transferencias_vehiculos)<>1
 or (select uso_iniciado_at from zx_vehiculos_prueba.vehiculos where id=v) is distinct from antes then raise exception 'Fallo 9';end if;
 begin perform zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',120,'entrega');raise exception 'Fallo 10';exception when serialization_failure then null;end;
 begin perform zx_vehiculos_prueba.transferir(op2,v,a,'e','a','b','B','usuario-b',110,'entrega');raise exception 'Fallo 11';exception when insufficient_privilege then null;end;
 n2:=zx_vehiculos_prueba.transferir(op2,v,n,'e','b','c','C','usuario-c',125,'entrega 2');
 if zx_vehiculos_prueba.transferir(op,v,a,'e','a','b','B','usuario-b',110,'entrega') is distinct from n
 or not exists(select 1 from zx_vehiculos_prueba.vehiculos where id=v and uso_actual_id=n2 and usuario_actual_id='c' and km_actual=125)
 or (select count(*) from zx_vehiculos_prueba.usos_vehiculos where estado in ('en_uso','pendiente_devolucion'))<>1
 or (select count(*) from zx_vehiculos_prueba.transferencias_vehiculos)<>2 then raise exception 'Fallo 12';end if;
 if has_schema_privilege('anon','zx_vehiculos_prueba','USAGE') or has_schema_privilege('authenticated','zx_vehiculos_prueba','USAGE')
 or has_function_privilege('anon','zx_vehiculos_prueba.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text)','EXECUTE')
 or has_function_privilege('authenticated','zx_vehiculos_prueba.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text)','EXECUTE')
 then raise exception 'Fallo 13';end if;
end$$;
rollback;
select 13 as comprobaciones_superadas,to_regnamespace('zx_vehiculos_prueba') is null as esquema_retirado;
