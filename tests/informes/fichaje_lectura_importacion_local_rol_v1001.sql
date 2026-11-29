-- Prueba de privilegios SOLO en PostgreSQL desechable de CI.
-- Requiere propietario del servidor temporal; no ejecutar en Supabase Cloud.
-- Conserva el fixture original y añade el control de RLS bajo un rol sin escritura.
-- Lectura de importación V1001: datos ficticios aislados, rollback obligatorio.
begin;
create schema zx_importacion_prueba_v1001;
create table zx_importacion_prueba_v1001.usuarios(id uuid primary key,empresa_id text,activo boolean,estado text);
create table zx_importacion_prueba_v1001.config_empresa(empresa_id text,modulos jsonb);
create table zx_importacion_prueba_v1001.jornadas(id bigint primary key,usuario_id text,fecha date,entrada timestamptz,salida timestamptz,estado text,es_festivo boolean,operacion_id uuid unique,segundos_objetivo integer,segundos_trabajados integer,segundos_descanso integer,segundos_comida integer,segundos_extra integer,config_precio_extra numeric,config_precio_extra_festiva numeric);
create table zx_importacion_prueba_v1001.fichajes(id bigint primary key,usuario_id text,jornada_id bigint,tipo text,created_at timestamptz,fecha timestamptz,operacion_id uuid unique);
create table zx_importacion_prueba_v1001.horas_extra_pro(id uuid primary key,usuario_id text,jornada_id text,fecha date,tipo text,estado text,minutos integer,precio_hora numeric,importe numeric);
create table zx_importacion_prueba_v1001.agenda_eventos(id uuid primary key,usuario_id text,origen_id text,origen text,fecha_inicio date);
create function zx_importacion_prueba_v1001.leer(text,text,date,uuid[])
returns table(completo boolean,"colisionExterna" boolean,jornadas jsonb,fichajes jsonb,"horasExtra" jsonb) language sql security invoker as $q$
with titular as materialized (
 select u.id from zx_importacion_prueba_v1001.usuarios u join zx_importacion_prueba_v1001.config_empresa c on c.empresa_id=u.empresa_id
 where u.id=$1::uuid and u.empresa_id=$2 and u.activo is true and lower(trim(u.estado))='activo'
 and c.modulos->'fichaje'='true'::jsonb
), limites as (
 select $3::date::timestamp at time zone 'Europe/Madrid' as desde,
 ($3::date+1)::timestamp at time zone 'Europe/Madrid' as hasta
), j as materialized (
 select x.* from zx_importacion_prueba_v1001.jornadas x cross join limites l
 where x.usuario_id=$1 and (
 x.fecha=$3::date or (x.entrada<l.hasta and (x.salida>l.desde or x.salida is null))
 or (x.entrada is null and x.fecha is null)
 )
), f as materialized (
 select x.* from zx_importacion_prueba_v1001.fichajes x cross join limites l
 where x.jornada_id in (select id from j)
 or (x.usuario_id=$1 and (x.created_at>=l.desde and x.created_at<l.hasta
 or (x.created_at is null and not exists(select 1 from zx_importacion_prueba_v1001.jornadas k where k.id=x.jornada_id))
 or ((to_jsonb(x)->>'fecha')::timestamptz>=l.desde and (to_jsonb(x)->>'fecha')::timestamptz<l.hasta)))
), h as materialized (
 select x.* from zx_importacion_prueba_v1001.horas_extra_pro x
 where x.jornada_id in (select id::text from j) or (x.usuario_id=$1 and (x.fecha=$3::date or x.fecha is null))
)
select (
 (select count(*) from titular)=1
 and (select count(*) from j)<=1000 and (select count(*) from f)<=20000 and (select count(*) from h)<=1000
 and not exists(select 1 from j where fecha is distinct from $3::date)
 and not exists(select 1 from f where usuario_id is distinct from $1 or created_at is null)
 and not exists(select 1 from h where usuario_id is distinct from $1 or fecha is distinct from $3::date)
 and not exists(select 1 from zx_importacion_prueba_v1001.agenda_eventos a
 where a.origen='fichaje_extra' and
 (a.origen_id in (select id::text from j) or (a.usuario_id=$1 and a.fecha_inicio=$3::date))
 and (a.usuario_id is distinct from $1 or a.origen_id is null or not exists(select 1 from j where id::text=a.origen_id)))
 ) as completo,
 (exists(select 1 from zx_importacion_prueba_v1001.jornadas x where x.operacion_id=any($4::uuid[]) and not exists(select 1 from j where j.id=x.id))
 or exists(select 1 from zx_importacion_prueba_v1001.fichajes x where x.operacion_id=any($4::uuid[]) and not exists(select 1 from f where f.id=x.id))) as "colisionExterna",
 coalesce((select jsonb_agg(jsonb_build_object('id',id::text,'operacion_id',operacion_id,'usuario_id',usuario_id,'fecha',fecha,'estado',estado,'es_festivo',es_festivo,'entrada',entrada,'salida',salida,'segundos_objetivo',segundos_objetivo,'segundos_trabajados',segundos_trabajados,'segundos_descanso',segundos_descanso,'segundos_comida',segundos_comida,'segundos_extra',segundos_extra,'config_precio_extra',config_precio_extra::text,'config_precio_extra_festiva',config_precio_extra_festiva::text) order by id) from (select * from j limit 1001) q),'[]'::jsonb) as jornadas,
 coalesce((select jsonb_agg(jsonb_build_object('id',id::text,'operacion_id',operacion_id,'usuario_id',usuario_id,'jornada_id',jornada_id::text,'tipo',tipo,'created_at',created_at) order by id) from (select * from f limit 20001) q),'[]'::jsonb) as fichajes,
 coalesce((select jsonb_agg(jsonb_build_object('id',id,'usuario_id',usuario_id,'jornada_id',jornada_id,'fecha',fecha,'tipo',tipo,'estado',estado,'minutos',minutos,'precio_hora',precio_hora::text,'importe',importe::text) order by id) from (select * from h limit 1001) q),'[]'::jsonb) as "horasExtra"
$q$;
insert into zx_importacion_prueba_v1001.usuarios values ('10000000-0000-4000-8000-000000000001','e',true,'Activo'),('10000000-0000-4000-8000-000000000002','otra',true,'Activo');
insert into zx_importacion_prueba_v1001.config_empresa values ('e','{"fichaje":true}'),('otra','{"fichaje":true}');
do $test$
declare r record;
begin
 select * into r from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004']::uuid[]);
 if r.completo is distinct from true or r."colisionExterna" is distinct from false or r.jornadas<>'[]'::jsonb then raise exception 'Fallo 1 dia vacio';end if;
 select * into r from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','otra','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[]);
 if r.completo is distinct from false then raise exception 'Fallo 2 empresa';end if;
 update zx_importacion_prueba_v1001.usuarios set activo=false where id='10000000-0000-4000-8000-000000000001';
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 3 inactivo';end if;
 update zx_importacion_prueba_v1001.usuarios set activo=true where id='10000000-0000-4000-8000-000000000001';
 update zx_importacion_prueba_v1001.config_empresa set modulos='{"fichaje":false}' where empresa_id='e';
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 4 desactivado';end if;
 update zx_importacion_prueba_v1001.config_empresa set modulos='{"fichaje":true}' where empresa_id='e';
 insert into zx_importacion_prueba_v1001.jornadas values (9007199254740993,'10000000-0000-4000-8000-000000000001','2026-11-30','2026-11-30 07:00Z','2026-11-30 16:30Z','cerrada',false,'10000000-0000-4000-8000-000000000003',28800,34200,0,0,5400,15,20);
 insert into zx_importacion_prueba_v1001.fichajes values (9007199254740994,'10000000-0000-4000-8000-000000000001',9007199254740993,'entrada','2026-11-30 07:00Z',null,'10000000-0000-4000-8000-000000000004');
 insert into zx_importacion_prueba_v1001.horas_extra_pro values ('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','9007199254740993','2026-11-30','normal','pagada',90,15,22.50);
 select * into r from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004']::uuid[]);
 if r.completo is distinct from true or r."colisionExterna" is distinct from false or r.jornadas->0->>'id'<>'9007199254740993' or r.fichajes->0->>'jornada_id'<>'9007199254740993' or r."horasExtra"->0->>'estado'<>'pagada' then raise exception 'Fallo 5 datos propios y bigint';end if;
 insert into zx_importacion_prueba_v1001.fichajes values (2,'10000000-0000-4000-8000-000000000002',9007199254740993,'salida','2026-11-30 16:30Z',null,null);
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 6 fichaje ajeno vinculado';end if;
 delete from zx_importacion_prueba_v1001.fichajes where id=2;
 insert into zx_importacion_prueba_v1001.horas_extra_pro values ('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000002','9007199254740993','2026-11-30','normal','pendiente',1,15,0.25);
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 7 extra ajena vinculada';end if;
 delete from zx_importacion_prueba_v1001.horas_extra_pro where usuario_id='10000000-0000-4000-8000-000000000002';
 insert into zx_importacion_prueba_v1001.fichajes values (3,'10000000-0000-4000-8000-000000000001',999,'entrada','2026-11-29 23:30Z',null,null);
 select * into r from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[]);
 if jsonb_array_length(r.fichajes)<>2 then raise exception 'Fallo 8 huerfano en dia Madrid';end if;
 delete from zx_importacion_prueba_v1001.fichajes where id=3;
 insert into zx_importacion_prueba_v1001.jornadas(id,usuario_id,fecha,entrada,salida,estado) values (4,'10000000-0000-4000-8000-000000000001','2026-11-29','2026-11-29 22:00Z',null,'abierta');
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 9 jornada anterior abierta';end if;
 delete from zx_importacion_prueba_v1001.jornadas where id=4;
 insert into zx_importacion_prueba_v1001.jornadas(id,usuario_id,fecha,entrada,salida,estado,operacion_id) values (5,'10000000-0000-4000-8000-000000000002','2026-11-29','2026-11-29 08:00Z','2026-11-29 10:00Z','cerrada','10000000-0000-4000-8000-000000000007');
 if (select "colisionExterna" from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000007']::uuid[])) is distinct from true then raise exception 'Fallo 10 colision jornada';end if;
 insert into zx_importacion_prueba_v1001.fichajes values (6,'10000000-0000-4000-8000-000000000002',5,'entrada','2026-11-29 08:00Z',null,'10000000-0000-4000-8000-000000000008');
 if (select "colisionExterna" from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000008']::uuid[])) is distinct from true then raise exception 'Fallo 11 colision fichaje';end if;
 insert into zx_importacion_prueba_v1001.agenda_eventos values ('10000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000001','999','fichaje_extra','2026-11-30');
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 12 agenda huerfana';end if;
 delete from zx_importacion_prueba_v1001.agenda_eventos;
 insert into zx_importacion_prueba_v1001.fichajes values (7,'10000000-0000-4000-8000-000000000001',999,'entrada',null,'2026-11-30 12:00Z',null);
 if (select completo from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[])) is distinct from false then raise exception 'Fallo 13 fecha sin created_at';end if;
end $test$;
delete from zx_importacion_prueba_v1001.fichajes where id=7;
create role zx_importacion_lector_prueba nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
revoke all on schema zx_importacion_prueba_v1001 from public;
grant usage on schema zx_importacion_prueba_v1001 to zx_importacion_lector_prueba;
grant select on all tables in schema zx_importacion_prueba_v1001 to zx_importacion_lector_prueba;
revoke all on function zx_importacion_prueba_v1001.leer(text,text,date,uuid[]) from public;
grant execute on function zx_importacion_prueba_v1001.leer(text,text,date,uuid[]) to zx_importacion_lector_prueba;
do $rls$
declare t text;
begin
 foreach t in array array['usuarios','config_empresa','jornadas','fichajes','horas_extra_pro','agenda_eventos'] loop
  execute format('alter table %I.%I enable row level security','zx_importacion_prueba_v1001',t);
  execute format('create policy lectura on %I.%I for select to %I using (true)','zx_importacion_prueba_v1001',t,'zx_importacion_lector_prueba');
 end loop;
end $rls$;
set local role zx_importacion_lector_prueba;
do $rol$
declare r record;
begin
 if current_user<>'zx_importacion_lector_prueba' then raise exception 'Fallo 14 rol';end if;
 if exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolcreaterole or rolcreatedb or rolbypassrls)) then raise exception 'Fallo 15 privilegios';end if;
 select * into r from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000003']::uuid[]);
 if r.completo is distinct from true or r.jornadas->0->>'id'<>'9007199254740993' then raise exception 'Fallo 16 lectura privada';end if;
 if (select "colisionExterna" from zx_importacion_prueba_v1001.leer('10000000-0000-4000-8000-000000000001','e','2026-11-30',array['10000000-0000-4000-8000-000000000007']::uuid[])) is distinct from true then raise exception 'Fallo 17 detectar otro titular mediante RLS';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='zx_importacion_prueba_v1001' and c.relkind='r' and (not c.relrowsecurity or not has_table_privilege(current_user,c.oid,'SELECT') or has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))) then raise exception 'Fallo 18 permisos de tablas';end if;
 begin
  update zx_importacion_prueba_v1001.jornadas set estado='abierta' where id=9007199254740993;
  raise exception 'Fallo 19 permite update';
 exception when insufficient_privilege then null;
 end;
 begin
  insert into zx_importacion_prueba_v1001.fichajes(id,usuario_id,jornada_id,tipo) values (8,'10000000-0000-4000-8000-000000000001',9007199254740993,'salida');
  raise exception 'Fallo 20 permite insert';
 exception when insufficient_privilege then null;
 end;
 begin
  delete from zx_importacion_prueba_v1001.horas_extra_pro where usuario_id='10000000-0000-4000-8000-000000000001';
  raise exception 'Fallo 21 permite delete';
 exception when insufficient_privilege then null;
 end;
end $rol$;
reset role;
rollback;
select 21 as comprobaciones_superadas,to_regnamespace('zx_importacion_prueba_v1001') is null and not exists(select 1 from pg_roles where rolname='zx_importacion_lector_prueba') as limpio;
