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
create table zx_vehiculos_prueba.usuarios(id uuid primary key,empresa_id text,nombre text,usuario text,activo boolean,estado text,rol text,permisos jsonb);
create table zx_vehiculos_prueba.config_empresa(empresa_id text primary key,modulos jsonb);
create table zx_vehiculos_prueba.vehiculos_auditoria(id uuid primary key default gen_random_uuid(),vehiculo_id text,matricula text,accion text,usuario_id text,usuario text,fecha timestamptz default now(),datos jsonb);
alter table zx_vehiculos_prueba.usuarios enable row level security;
alter table zx_vehiculos_prueba.config_empresa enable row level security;
alter table zx_vehiculos_prueba.vehiculos_auditoria enable row level security;
revoke all on all tables in schema zx_vehiculos_prueba from public,anon,authenticated;
insert into zx_vehiculos_prueba.config_empresa values('e','{"vehiculos":true}'),('otra','{"vehiculos":true}');
insert into zx_vehiculos_prueba.usuarios values
('10000000-0000-4000-8000-000000000001','e','Responsable','a',true,'Activo','operario','{"modulos":{"vehiculos":true}}'),
('10000000-0000-4000-8000-000000000002','e','Receptor','b',true,'Activo','operario','{"modulos":{"vehiculos":true}}'),
('10000000-0000-4000-8000-000000000003','e','Supervisor','s',true,'Activo','supervisor','{"modulos":{"vehiculos":true}}'),
('10000000-0000-4000-8000-000000000004','e','Encargado','j',true,'Activo','encargado','{"modulos":{"vehiculos":true}}'),
('10000000-0000-4000-8000-000000000005','otra','Otro','o',true,'Activo','administrador','{}'),
('10000000-0000-4000-8000-000000000006','e','Baja','i',false,'Baja','operario','{"modulos":{"vehiculos":true}}'),
('10000000-0000-4000-8000-000000000007','e','Operario ajeno','x',true,'Activo','operario','{"modulos":{"vehiculos":true}}');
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
 join pg_namespace n on n.nspname='zx_vehiculos_prueba'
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
declare v zx_vehiculos_prueba.vehiculos%rowtype;a zx_vehiculos_prueba.usos_vehiculos%rowtype;t zx_vehiculos_prueba.transferencias_vehiculos%rowtype;n uuid;instante timestamptz;motivo_limpio text:=btrim(p_motivo);
 actor zx_vehiculos_prueba.usuarios%rowtype; receptor zx_vehiculos_prueba.usuarios%rowtype; cfg zx_vehiculos_prueba.config_empresa%rowtype;
 aud zx_vehiculos_prueba.vehiculos_auditoria%rowtype; rol_actor text; nombre_actor text; anterior text; gestor boolean;
begin
 if p_op is null or p_veh is null or p_uso is null or nullif(btrim(p_empresa),'') is null
 or p_actor is null or p_actor !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or p_nuevo is null or p_nuevo !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or nullif(btrim(p_nombre),'') is null or nullif(motivo_limpio,'') is null
 or p_km is null or not(p_km between 0 and 2147483647 and p_km=trunc(p_km))
 or (p_lat is null)<>(p_lng is null)
 or (p_lat is not null and not(p_lat between -90 and 90 and p_lng between -180 and 180))
 then raise exception using errcode='22023',message='Datos invalidos';end if;
 select * into v from zx_vehiculos_prueba.vehiculos where id=p_veh for update;
 if not found or v.empresa_id is distinct from p_empresa then raise exception using errcode='42501',message='Vehiculo no autorizado';end if;
 -- Bloquear permisos vigentes durante la operación, sin confiar en el cliente.
 select * into actor from zx_vehiculos_prueba.usuarios where id=p_actor::uuid and empresa_id=p_empresa for share;
 if not found or actor.activo is distinct from true or lower(btrim(coalesce(actor.estado,'')))<>'activo'
 then raise exception using errcode='42501',message='Actor no autorizado';end if;
 select * into strict cfg from zx_vehiculos_prueba.config_empresa where empresa_id=p_empresa for share;
 rol_actor:=lower(btrim(coalesce(actor.rol,'')));
 gestor:=rol_actor in ('administrador','gerente','supervisor','encargado','administrativo','oficina');
 if cfg.modulos->'vehiculos' is distinct from 'true'::jsonb
 or rol_actor not in ('administrador','desarrollador','developer','gerente','supervisor','encargado','administrativo','oficina','usuario','operario')
 or (rol_actor not in ('administrador','desarrollador','developer') and actor.permisos#>'{modulos,vehiculos}' is distinct from 'true'::jsonb)
 then raise exception using errcode='42501',message='Modulo no autorizado';end if;
 nombre_actor:=coalesce(nullif(btrim(actor.nombre),''),nullif(btrim(actor.usuario),''),p_actor);
 select * into t from zx_vehiculos_prueba.transferencias_vehiculos where id=p_op;
 if found then
  if t.vehiculo_id is distinct from p_veh::text or t.empresa_id is distinct from p_empresa
  or t.uso_anterior_id is distinct from p_uso
  or t.usuario_nuevo_id is distinct from p_nuevo or t.nombre_nuevo is distinct from p_nombre
  or t.usuario_nuevo is distinct from p_usuario or t.km_transferencia is distinct from p_km
  or t.motivo is distinct from motivo_limpio or t.lat is distinct from p_lat or t.lng is distinct from p_lng
  or t.dispositivo is distinct from p_dispositivo or t.estado is distinct from 'confirmada' or t.uso_nuevo_id is null
  then raise exception using errcode='40001',message='Operacion incompatible';end if;
  select * into aud from zx_vehiculos_prueba.vehiculos_auditoria where id=p_op;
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
 select * into receptor from zx_vehiculos_prueba.usuarios where id=p_nuevo::uuid and empresa_id=p_empresa for share;
 if not found or receptor.activo is distinct from true or lower(btrim(coalesce(receptor.estado,'')))<>'activo'
 or nullif(btrim(receptor.rol),'') is null or lower(btrim(receptor.rol))='invitado'
 or p_nombre is distinct from coalesce(nullif(btrim(receptor.nombre),''),nullif(btrim(receptor.usuario),''))
 or p_usuario is distinct from nullif(btrim(receptor.usuario),'')
 then raise exception using errcode='42501',message='Destinatario no autorizado';end if;
 if v.activo is distinct from true or v.en_uso is distinct from true or v.uso_actual_id is distinct from p_uso
 or v.estado_flota is null or v.estado_flota not in ('en_uso','pendiente_devolucion')
 then raise exception using errcode='40001',message='Estado cambiado';end if;
 select * into a from zx_vehiculos_prueba.usos_vehiculos where id=p_uso for update;
 if not found or a.vehiculo_id is distinct from p_veh::text or a.empresa_id is distinct from p_empresa
 or a.usuario_id is distinct from anterior or a.estado not in ('en_uso','pendiente_devolucion') or a.fin_at is not null
 or v.km_actual is null or a.km_inicio is null or p_km<v.km_actual or p_km<a.km_inicio
 then raise exception using errcode='40001',message='Uso o kilometraje incompatible';end if;
 instante:=clock_timestamp();
 if a.inicio_at>instante then raise exception using errcode='40001',message='Fecha incompatible';end if;
 n:=gen_random_uuid();
 update zx_vehiculos_prueba.usos_vehiculos set estado='transferido',fin_at=instante,km_fin=p_km,lat_fin=p_lat,lng_fin=p_lng,direccion_fin=null,
 motivo_fin='Transferido a '||p_nombre||' · '||motivo_limpio,dispositivo_fin=p_dispositivo,actualizado_por=p_actor where id=p_uso;
 insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,usuario_id,usuario,nombre_usuario,estado,tipo_uso,
 inicio_at,km_inicio,lat_inicio,lng_inicio,motivo_inicio,dispositivo_inicio,uso_anterior_id,usuario_anterior_id,
 usuario_anterior_nombre,tomado_sin_liberacion,seguimiento_gps_activo,creado_por)
 values(n,p_empresa,p_veh::text,v.matricula,p_nuevo,p_usuario,p_nombre,'en_uso','laboral',instante,p_km,p_lat,p_lng,
 'Transferencia recibida de '||coalesce(a.nombre_usuario,v.usuario_actual_nombre,'otro trabajador')||' · '||motivo_limpio,
 p_dispositivo,p_uso,anterior,a.nombre_usuario,false,false,p_actor);
 insert into zx_vehiculos_prueba.transferencias_vehiculos(id,empresa_id,vehiculo_id,vehiculo_matricula,uso_anterior_id,uso_nuevo_id,
 usuario_anterior_id,usuario_anterior,nombre_anterior,usuario_nuevo_id,usuario_nuevo,nombre_nuevo,estado,km_transferencia,
 lat,lng,mensaje_usuario_anterior,avisar_al_liberar,aviso_liberacion_enviado,motivo,dispositivo,confirmado_por,confirmado_at)
 values(p_op,p_empresa,p_veh::text,v.matricula,p_uso,n,anterior,a.usuario,a.nombre_usuario,p_nuevo,p_usuario,p_nombre,'confirmada',
 p_km,p_lat,p_lng,'Vehículo transferido a '||p_nombre,false,false,motivo_limpio,p_dispositivo,nombre_actor,instante);
 update zx_vehiculos_prueba.vehiculos set uso_actual_id=n,usuario_actual_id=p_nuevo,usuario_actual_nombre=p_nombre,uso_iniciado_at=instante,
 estado_flota='en_uso',km_actual=p_km::integer,en_uso=true where id=p_veh;
 -- El historial forma parte de la misma transacción; no se silencia su fallo.
 insert into zx_vehiculos_prueba.vehiculos_auditoria(id,vehiculo_id,matricula,accion,usuario_id,usuario,fecha,datos)
 values(p_op,p_veh::text,v.matricula,'transferir_vehiculo',p_actor,nombre_actor,instante,
 jsonb_build_object('empresa_id',p_empresa,'operacion_id',p_op,'motivo',motivo_limpio,
 'uso_anterior_id',p_uso,'uso_nuevo_id',n,'usuario_anterior_id',anterior,'nombre_anterior',a.nombre_usuario,
 'usuario_nuevo_id',p_nuevo,'nombre_nuevo',p_nombre,'km_transferencia',p_km));
 return n;
end$$;
revoke all on function zx_vehiculos_privado.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text) from public,anon,authenticated;
insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values('10000000-0000-4000-8000-000000000011','e','0000ZZZ',100,'10000000-0000-4000-8000-000000000021','10000000-0000-4000-8000-000000000001','Responsable','en_uso',true); insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values('10000000-0000-4000-8000-000000000021','e','10000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000001','a','Responsable',90,'laboral');
insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values('10000000-0000-4000-8000-000000000012','e','0000ZZZ',100,'10000000-0000-4000-8000-000000000022','10000000-0000-4000-8000-000000000001','Responsable','en_uso',true); insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values('10000000-0000-4000-8000-000000000022','e','10000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000001','a','Responsable',90,'laboral');
insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values('10000000-0000-4000-8000-000000000013','e','0000ZZZ',100,'10000000-0000-4000-8000-000000000023','10000000-0000-4000-8000-000000000001','Responsable','en_uso',true); insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values('10000000-0000-4000-8000-000000000023','e','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000001','a','Responsable',90,'laboral');
insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values('10000000-0000-4000-8000-000000000014','e','0000ZZZ',100,'10000000-0000-4000-8000-000000000024','10000000-0000-4000-8000-000000000001','Responsable','en_uso',true); insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values('10000000-0000-4000-8000-000000000024','e','10000000-0000-4000-8000-000000000014','10000000-0000-4000-8000-000000000001','a','Responsable',90,'laboral');
insert into zx_vehiculos_prueba.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values('10000000-0000-4000-8000-000000000015','e','0000ZZZ',100,'10000000-0000-4000-8000-000000000025','10000000-0000-4000-8000-000000000001','Responsable','en_uso',true); insert into zx_vehiculos_prueba.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values('10000000-0000-4000-8000-000000000025','e','10000000-0000-4000-8000-000000000015','10000000-0000-4000-8000-000000000001','a','Responsable',90,'laboral');create schema zx_avisos_prueba_v1001;
revoke all on schema zx_avisos_prueba_v1001 from public,anon,authenticated;
create table zx_avisos_prueba_v1001.preferencias(empresa_id text primary key,habilitado boolean not null default false);
create table zx_avisos_prueba_v1001.registro(empresa_id text not null,usuario_id text not null,fecha date not null,tipo text not null,
 estado text not null default 'reservado',reservado_en timestamptz not null default clock_timestamp(),resuelto_en timestamptz,intento smallint not null default 1);
alter table zx_avisos_prueba_v1001.registro add constraint registro_check CHECK ((((estado = 'reservado'::text) AND (resuelto_en IS NULL)) OR ((estado <> 'reservado'::text) AND (resuelto_en IS NOT NULL))));
alter table zx_avisos_prueba_v1001.registro add constraint registro_check1 CHECK (((tipo <> 'normales'::text) OR (EXTRACT(isodow FROM fecha) = (5)::numeric)));
alter table zx_avisos_prueba_v1001.registro add constraint registro_check2 CHECK (((tipo <> 'extras'::text) OR (EXTRACT(isodow FROM fecha) = (4)::numeric)));
alter table zx_avisos_prueba_v1001.registro add constraint registro_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES zx_avisos_prueba_v1001.preferencias(empresa_id);
alter table zx_avisos_prueba_v1001.registro add constraint registro_estado_check CHECK ((estado = ANY (ARRAY['reservado'::text, 'aceptado'::text, 'fallido'::text, 'incierto'::text])));
alter table zx_avisos_prueba_v1001.registro add constraint registro_intento_check CHECK (((intento = 1) OR ((intento = 2) AND (tipo = ANY (ARRAY['entrada'::text, 'inicio_comida'::text, 'fin_comida'::text, 'salida'::text])))));
alter table zx_avisos_prueba_v1001.registro add constraint registro_pkey PRIMARY KEY (empresa_id, usuario_id, fecha, tipo, intento);
alter table zx_avisos_prueba_v1001.registro add constraint registro_tipo_check CHECK ((tipo = ANY (ARRAY['entrada'::text, 'inicio_comida'::text, 'fin_comida'::text, 'salida'::text, 'normales'::text, 'extras'::text])));
alter table zx_avisos_prueba_v1001.registro add constraint registro_usuario_id_check CHECK (((length(btrim(usuario_id)) >= 1) AND (length(btrim(usuario_id)) <= 200)));
alter table zx_avisos_prueba_v1001.preferencias enable row level security;
alter table zx_avisos_prueba_v1001.registro enable row level security;
revoke all on all tables in schema zx_avisos_prueba_v1001 from public,anon,authenticated;
insert into zx_avisos_prueba_v1001.preferencias values('e',true),('otra',false);
-- Avisos de transferencias V1001. Candidato sin instalar. No ejecutar en producción.
-- Extiende el registro privado existente; conserva las claves de avisos laborales.
-- Un código de evento vehiculo_transferido:<uuid> identifica una única transferencia.
-- No concede permisos, no habilita avisos, no envía notificaciones.
do $pre$
begin
 if not exists(select 1 from pg_constraint where conrelid='zx_avisos_prueba_v1001.registro'::regclass
  and conname='registro_pkey' and pg_get_constraintdef(oid)='PRIMARY KEY (empresa_id, usuario_id, fecha, tipo, intento)')
 or not exists(select 1 from pg_constraint where conrelid='zx_avisos_prueba_v1001.registro'::regclass
  and conname='registro_tipo_check' and pg_get_constraintdef(oid)='CHECK ((tipo = ANY (ARRAY[''entrada''::text, ''inicio_comida''::text, ''fin_comida''::text, ''salida''::text, ''normales''::text, ''extras''::text])))')
 then raise exception 'Registro de avisos distinto de la version comprobada';end if;
 if exists(select 1 from (values ('zx_vehiculos_prueba.vehiculos_auditoria'),('zx_vehiculos_prueba.transferencias_vehiculos'),('zx_vehiculos_prueba.usuarios'),('zx_avisos_prueba_v1001.registro'),('zx_avisos_prueba_v1001.preferencias')) t(nombre)
  left join pg_class c on c.oid=to_regclass(t.nombre)
  where c.oid is null or not c.relrowsecurity or exists(select 1 from (values ('anon'),('authenticated')) r(rol)
   where has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 then raise exception using errcode='42501',message='Fuentes de avisos no protegidas';end if;
end $pre$;
alter table zx_avisos_prueba_v1001.registro drop constraint registro_tipo_check;
alter table zx_avisos_prueba_v1001.registro add constraint registro_tipo_check
 check(tipo in ('entrada','inicio_comida','fin_comida','salida','normales','extras')
  or tipo ~ '^vehiculo_transferido:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
-- Un solo aviso por operación incluso si se modificase posteriormente la fecha.
create unique index zx_registro_transferencia_unica on zx_avisos_prueba_v1001.registro(tipo)
 where tipo like 'vehiculo_transferido:%';
create function zx_avisos_prueba_v1001.reservar_transferencia(p_operacion uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog,pg_temp as $func$
declare n integer;
begin
 if p_operacion is null then return false;end if;
 insert into zx_avisos_prueba_v1001.registro(empresa_id,usuario_id,fecha,tipo,intento)
 select t.empresa_id,t.usuario_nuevo_id,(t.confirmado_at at time zone 'Europe/Madrid')::date,
  'vehiculo_transferido:'||t.id::text,1
 from zx_vehiculos_prueba.transferencias_vehiculos t
 join zx_vehiculos_prueba.vehiculos_auditoria a on a.id=t.id and a.accion='transferir_vehiculo' and a.vehiculo_id=t.vehiculo_id
  and a.datos->>'empresa_id'=t.empresa_id and a.datos->>'operacion_id'=t.id::text
  and a.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and a.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
  and a.datos->>'uso_anterior_id'=t.uso_anterior_id::text and a.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join zx_vehiculos_prueba.usuarios u on u.id::text=t.usuario_nuevo_id and u.empresa_id=t.empresa_id
 join zx_avisos_prueba_v1001.preferencias p on p.empresa_id=t.empresa_id
 where t.id=p_operacion and t.estado='confirmada' and t.uso_nuevo_id is not null
  and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
  and u.activo and lower(btrim(u.estado))='activo' and lower(btrim(coalesce(u.rol,''))) not in ('','invitado')
  and p.habilitado
 on conflict do nothing;
 get diagnostics n=row_count;
 return n=1;
end $func$;
revoke all on function zx_avisos_prueba_v1001.reservar_transferencia(uuid) from public,anon,authenticated;
-- Cuentas y suscripciones ficticias; nunca se toca auth.users real.
create table zx_avisos_prueba_v1001.cuentas_ficticias(id uuid primary key,raw_app_meta_data jsonb,role text,is_anonymous boolean,deleted_at timestamptz,email_confirmed_at timestamptz,banned_until timestamptz);
create table zx_avisos_prueba_v1001.suscripciones(endpoint text primary key,propietario uuid,usuario_id uuid,empresa_id text,p256dh text,auth_secret text,activa boolean,vence_en timestamptz);
alter table zx_avisos_prueba_v1001.suscripciones enable row level security;
alter table zx_avisos_prueba_v1001.cuentas_ficticias enable row level security;
revoke all on zx_avisos_prueba_v1001.suscripciones,zx_avisos_prueba_v1001.cuentas_ficticias from public,anon,authenticated;
CREATE OR REPLACE FUNCTION zx_avisos_prueba_v1001.registrar(p_empresa text, p_usuario text, p_fecha date, p_tipo text, p_intento integer, p_estado text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare n integer;
begin
 if p_estado is null or p_estado not in ('aceptado','fallido','incierto') then raise exception 'Estado de aviso no válido'; end if;
 if p_intento is null or p_intento not in (1,2) then return false; end if;
 update zx_avisos_prueba_v1001.registro set estado=p_estado,resuelto_en=clock_timestamp()
 where empresa_id=p_empresa and usuario_id=p_usuario and fecha=p_fecha and tipo=p_tipo and intento=p_intento and estado='reservado';
 get diagnostics n=row_count;
 return n=1;
end $function$
;
revoke all on function zx_avisos_prueba_v1001.registrar(text,text,date,text,integer,text) from public,anon,authenticated;
create function zx_avisos_prueba_v1001.seguridad() returns table(total integer,cerradas boolean) language sql as $q$select count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (
 has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
)),false) as cerradas from (values
 ('zx_vehiculos_prueba','usuarios'),('zx_vehiculos_prueba','config_empresa'),('zx_vehiculos_prueba','vehiculos'),('zx_vehiculos_prueba','usos_vehiculos'),
 ('zx_vehiculos_prueba','transferencias_vehiculos'),('zx_vehiculos_prueba','vehiculos_auditoria'),
 ('zx_avisos_prueba_v1001','preferencias'),('zx_avisos_prueba_v1001','registro'),('zx_avisos_prueba_v1001','suscripciones')
) t(esquema,nombre)
 join pg_namespace n on n.nspname=t.esquema
 join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
 cross join (values ('anon'),('authenticated')) r(rol)$q$;
create function zx_avisos_prueba_v1001.cuenta(uuid,uuid,uuid,text,text) returns table(propietario text,usuario_id text,empresa_id text,fecha text) language sql as $q$select a.id::text as propietario,u.id::text as usuario_id,u.empresa_id,
 to_char(t.confirmado_at at time zone 'Europe/Madrid','YYYY-MM-DD') as fecha
 from zx_vehiculos_prueba.transferencias_vehiculos t
 join zx_vehiculos_prueba.vehiculos_auditoria h on h.id=t.id and h.accion='transferir_vehiculo' and h.vehiculo_id=t.vehiculo_id
 and h.datos->>'empresa_id'=t.empresa_id and h.datos->>'operacion_id'=t.id::text
 and h.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and h.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
 and h.datos->>'uso_anterior_id'=t.uso_anterior_id::text and h.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join zx_vehiculos_prueba.vehiculos v on v.id::text=t.vehiculo_id and v.empresa_id=t.empresa_id
 and v.uso_actual_id=t.uso_nuevo_id and v.usuario_actual_id=t.usuario_nuevo_id and v.activo and v.en_uso
 join zx_vehiculos_prueba.usos_vehiculos x on x.id=t.uso_nuevo_id and x.vehiculo_id=t.vehiculo_id and x.empresa_id=t.empresa_id
 and x.usuario_id=t.usuario_nuevo_id and x.estado in ('en_uso','pendiente_devolucion') and x.fin_at is null
 join zx_vehiculos_prueba.usuarios u on u.id::text=t.usuario_nuevo_id and u.empresa_id=t.empresa_id
 join zx_vehiculos_prueba.config_empresa c on c.empresa_id=t.empresa_id
 join zx_avisos_prueba_v1001.cuentas_ficticias a on a.raw_app_meta_data->>'zentryx_usuario_id'=u.id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=u.empresa_id
 join zx_avisos_prueba_v1001.preferencias p on p.empresa_id=u.empresa_id and p.habilitado
 where t.id=$1::uuid and t.estado='confirmada' and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and u.activo and lower(btrim(u.estado))='activo' and lower(btrim(u.rol))='administrador'
 and c.modulos->'vehiculos'='true'::jsonb
 and a.role='authenticated' and a.is_anonymous=false and a.deleted_at is null and a.email_confirmed_at is not null
 and (a.banned_until is null or a.banned_until<=clock_timestamp())
 and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb
 and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb
 and a.id=$2::uuid and u.id=$3::uuid and u.empresa_id=$4
 and exists(select 1 from zx_avisos_prueba_v1001.suscripciones s where s.propietario=a.id and s.usuario_id=u.id and s.empresa_id=u.empresa_id
 and s.activa and s.vence_en>clock_timestamp() and encode(sha256(convert_to(s.endpoint,'UTF8')),'hex')=$5)
 limit 2$q$;
create function zx_avisos_prueba_v1001.reserva(uuid) returns boolean language sql as $q$select zx_avisos_prueba_v1001.reservar_transferencia($1::uuid) as reservado$q$;
create function zx_avisos_prueba_v1001.vigente(text,text,date,text) returns boolean language sql as $q$select exists(select 1 from zx_avisos_prueba_v1001.registro where empresa_id=$1 and usuario_id=$2 and fecha=$3::date and tipo=$4 and intento=1 and estado='reservado') as vigente$q$;
create function zx_avisos_prueba_v1001.dispositivo(uuid,uuid,text,text,text,text,text) returns boolean language sql as $q$select exists(select 1 from zx_avisos_prueba_v1001.suscripciones where propietario=$1::uuid and usuario_id=$2::uuid and empresa_id=$3
 and endpoint=$4 and p256dh=$5 and auth_secret=$6 and activa and vence_en>clock_timestamp()
 and encode(sha256(convert_to(endpoint,'UTF8')),'hex')=$7) as vigente$q$;
create function zx_avisos_prueba_v1001.resultado(text,text,date,text,text) returns boolean language sql as $q$select zx_avisos_prueba_v1001.registrar($1,$2,$3::date,$4,1,$5) as registrado$q$;
update zx_vehiculos_prueba.usuarios set rol='administrador' where id='10000000-0000-4000-8000-000000000002';
insert into zx_avisos_prueba_v1001.cuentas_ficticias values('10000000-0000-4000-8000-000000000100','{"zentryx_usuario_id":"10000000-0000-4000-8000-000000000002","zentryx_empresa_id":"e","zentryx_informes_habilitado":true,"zentryx_avisos_piloto":true}','authenticated',false,null,clock_timestamp(),null);
insert into zx_avisos_prueba_v1001.suscripciones values('https://fcm.googleapis.com/fcm/send/zx-ficticio','10000000-0000-4000-8000-000000000100','10000000-0000-4000-8000-000000000002','e','clave-ficticia','secreto-ficticio',true,clock_timestamp()+interval '1 day');
-- V1002: consulta real de recuperación de avisos; no emite mensajes.
create function zx_avisos_prueba_v1001.pendientes(text,text,integer)
returns table(operacion_id text) language sql security invoker as $q$select t.id::text as operacion_id
 from zx_vehiculos_prueba.transferencias_vehiculos t
 join zx_vehiculos_prueba.vehiculos_auditoria h on h.id=t.id and h.accion='transferir_vehiculo' and h.vehiculo_id=t.vehiculo_id
 and h.datos->>'empresa_id'=t.empresa_id and h.datos->>'operacion_id'=t.id::text
 and h.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and h.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
 and h.datos->>'uso_anterior_id'=t.uso_anterior_id::text and h.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join zx_vehiculos_prueba.vehiculos v on v.id::text=t.vehiculo_id and v.empresa_id=t.empresa_id
 and v.uso_actual_id=t.uso_nuevo_id and v.usuario_actual_id=t.usuario_nuevo_id and v.activo and v.en_uso
 join zx_vehiculos_prueba.usos_vehiculos x on x.id=t.uso_nuevo_id and x.vehiculo_id=t.vehiculo_id and x.empresa_id=t.empresa_id
 and x.usuario_id=t.usuario_nuevo_id and x.estado in ('en_uso','pendiente_devolucion') and x.fin_at is null
 where t.empresa_id=$1 and t.usuario_nuevo_id=$2 and t.estado='confirmada'
 and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and not exists(select 1 from zx_avisos_prueba_v1001.registro r where r.tipo='vehiculo_transferido:'||t.id::text)
 order by t.confirmado_at,t.id limit $3::integer$q$;
do $test$
declare lista text[]; op text;
begin
 perform zx_vehiculos_privado.transferir('10000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000021','e','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Receptor','b',110,'entrega');
 perform zx_vehiculos_privado.transferir('10000000-0000-4000-8000-000000000032','10000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000022','e','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Receptor','b',110,'entrega');
 perform zx_vehiculos_privado.transferir('10000000-0000-4000-8000-000000000033','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000023','e','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Receptor','b',110,'entrega');
 perform zx_vehiculos_privado.transferir('10000000-0000-4000-8000-000000000034','10000000-0000-4000-8000-000000000014','10000000-0000-4000-8000-000000000024','e','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Receptor','b',110,'entrega');
 perform zx_vehiculos_privado.transferir('10000000-0000-4000-8000-000000000035','10000000-0000-4000-8000-000000000015','10000000-0000-4000-8000-000000000025','e','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Receptor','b',110,'entrega');
 -- Fechas deterministas, sin depender de la velocidad de cada llamada.
 update zx_vehiculos_prueba.transferencias_vehiculos set confirmado_at=clock_timestamp()-interval '5 minutes' where id='10000000-0000-4000-8000-000000000031';
 update zx_vehiculos_prueba.transferencias_vehiculos set confirmado_at=clock_timestamp()-interval '4 minutes' where id='10000000-0000-4000-8000-000000000032';
 select array_agg(operacion_id) into lista from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10);
 if cardinality(lista) is distinct from 5 then raise exception 'Fallo 1 cinco operaciones';end if;
 select operacion_id into op from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',1);
 if op is distinct from '10000000-0000-4000-8000-000000000031' then raise exception 'Fallo 2 orden y limite';end if;
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('otra','10000000-0000-4000-8000-000000000002',10)) or exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000001',10)) then raise exception 'Fallo 3 empresa o destinatario';end if;
 if not zx_avisos_prueba_v1001.reserva('10000000-0000-4000-8000-000000000031') then raise exception 'Reserva de ensayo';end if;
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10) where operacion_id='10000000-0000-4000-8000-000000000031') then raise exception 'Fallo 4 reserva previa';end if;
 if not zx_avisos_prueba_v1001.resultado('e','10000000-0000-4000-8000-000000000002',(select (confirmado_at at time zone 'Europe/Madrid')::date from zx_vehiculos_prueba.transferencias_vehiculos where id='10000000-0000-4000-8000-000000000031'),'vehiculo_transferido:10000000-0000-4000-8000-000000000031','incierto') then raise exception 'Resultado de ensayo';end if;
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10) where operacion_id='10000000-0000-4000-8000-000000000031') then raise exception 'Fallo 5 resultado incierto';end if;
 update zx_vehiculos_prueba.transferencias_vehiculos set confirmado_at=clock_timestamp()-interval '25 hours' where id='10000000-0000-4000-8000-000000000032';
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10) where operacion_id='10000000-0000-4000-8000-000000000032') then raise exception 'Fallo 6 caducidad';end if;
 update zx_vehiculos_prueba.vehiculos set uso_actual_id=null where id='10000000-0000-4000-8000-000000000013';
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10) where operacion_id='10000000-0000-4000-8000-000000000033') then raise exception 'Fallo 7 asignacion cambiada';end if;
 update zx_vehiculos_prueba.vehiculos_auditoria set datos=jsonb_set(datos,'{empresa_id}','"otra"') where id='10000000-0000-4000-8000-000000000034';
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10) where operacion_id='10000000-0000-4000-8000-000000000034') then raise exception 'Fallo 8 auditoria incompatible';end if;
 select array_agg(operacion_id) into lista from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10);
 if lista is distinct from array['10000000-0000-4000-8000-000000000035']::text[] then raise exception 'Fallo 9 solo pendiente valida';end if;
 update zx_vehiculos_prueba.usos_vehiculos set fin_at=clock_timestamp() where id=(select uso_nuevo_id from zx_vehiculos_prueba.transferencias_vehiculos where id='10000000-0000-4000-8000-000000000035');
 if exists(select 1 from zx_avisos_prueba_v1001.pendientes('e','10000000-0000-4000-8000-000000000002',10)) then raise exception 'Fallo 10 uso cerrado';end if;
end $test$;
rollback;
select 10 as comprobaciones_superadas,to_regnamespace('zx_avisos_prueba_v1001') is null and to_regnamespace('zx_vehiculos_prueba') is null and to_regnamespace('zx_vehiculos_privado') is null as limpio;
