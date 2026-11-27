\set ON_ERROR_STOP on
-- Únicamente para un PostgreSQL desechable y vacío. Nunca ejecutar en Supabase real.
do $$
begin
  if current_database() <> 'zx_firmas_test'
     or to_regclass('public.jornadas') is not null
     or to_regclass('public.fichajes') is not null
     or exists (select 1 from pg_namespace where nspname='auth') then
    raise exception 'Se requiere una base de pruebas vacía llamada zx_firmas_test';
  end if;
end $$;

create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt()->>'sub','')::uuid
$$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.jwt(), auth.uid() to anon,authenticated;

create table public.jornadas (
 id bigint primary key, usuario_id text, fecha date, estado text,
 entrada timestamptz, salida timestamptz, segundos_objetivo integer,
 minutos_objetivo integer, segundos_trabajados integer, minutos_trabajados integer,
 es_festivo boolean, tipo_festivo text, tipo_ausencia text,
 config_hora_entrada time, config_hora_salida time
);
create table public.fichajes (
 id bigint primary key, usuario_id text, jornada_id bigint,
 tipo text, created_at timestamptz, modificado_en timestamptz
);
grant select on public.jornadas,public.fichajes to authenticated;
insert into public.jornadas (id,usuario_id,fecha,estado,entrada,salida,segundos_objetivo,segundos_trabajados)
 values
 (1,'trabajador-a','2025-11-24','cerrada','2025-11-24 08:00+01','2025-11-24 17:00+01',28800,28800),
 (2,'trabajador-b','2025-11-24','cerrada','2025-11-24 09:00+01','2025-11-24 18:00+01',28800,28800),
 (3,'trabajador-a','2025-11-25','abierta','2025-11-25 08:00+01',null,28800,0);
insert into public.fichajes (id,usuario_id,jornada_id,tipo,created_at) values
 (1,'trabajador-a',1,'entrada','2025-11-24 08:00+01'),
 (2,'trabajador-a',1,'inicio_comida','2025-11-24 14:00+01'),
 (3,'trabajador-a',1,'fin_comida','2025-11-24 15:00+01'),
 (4,'trabajador-a',1,'salida','2025-11-24 17:00+01'),
 (5,'trabajador-b',2,'entrada','2025-11-24 09:00+01'),
 (6,'trabajador-b',2,'salida','2025-11-24 18:00+01'),
 (7,'trabajador-a',3,'entrada','2025-11-25 08:00+01');

\ir ../pendientes/SQL_FIRMAS_JORNADA_V1.sql

-- PNG sintético; el SQL V1 valida formato y tamaño, no decodifica el archivo.
create function public.zx_test_png() returns text language sql immutable as $$
 select 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV1sAAAAASUVORK5CYII='::text
$$;
set role anon;
do $$ begin
  begin perform count(*) from public.firmas_jornada_diaria;
    raise exception 'FALLO: lectura anónima';
  exception when insufficient_privilege then raise notice 'OK 01: lectura anónima bloqueada'; end;
  begin perform public.zx_firma_contexto_v1('2025-11-24');
    raise exception 'FALLO: contexto anónimo';
  exception when insufficient_privilege then raise notice 'OK 02: contexto anónimo bloqueado'; end;
  begin insert into public.firmas_jornada_diaria(fecha,firma_png,contexto)
    values ('2025-11-24',public.zx_test_png(),'{}');
    raise exception 'FALLO: escritura anónima';
  exception when insufficient_privilege then raise notice 'OK 03: escritura anónima bloqueada'; end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"zentryx_usuario_id":"trabajador-a"},"is_anonymous":false}',false);
do $$ declare c jsonb; begin
  c:=public.zx_firma_contexto_v1('2025-11-24');
  if jsonb_array_length(c->'jornadas')<>1 or c->'jornadas'->0->>'id'<>'1'
     or jsonb_array_length(c->'fichajes')<>4 then raise exception 'FALLO: contexto propio'; end if;
  raise notice 'OK 04: contexto propio';
  insert into public.firmas_jornada_diaria(fecha,firma_png,contexto) values ('2025-11-24',public.zx_test_png(),c);
  if (select count(*) from public.firmas_jornada_diaria)<>1 then raise exception 'FALLO: guardado propio'; end if;
  raise notice 'OK 05: guardado propio';
  begin update public.firmas_jornada_diaria set firma_png=public.zx_test_png();
    raise exception 'FALLO: actualización';
  exception when insufficient_privilege then raise notice 'OK 06: actualización bloqueada'; end;
  begin delete from public.firmas_jornada_diaria;
    raise exception 'FALLO: borrado';
  exception when insufficient_privilege then raise notice 'OK 07: borrado bloqueado'; end;
  begin insert into public.firmas_jornada_diaria(propietario,fecha,firma_png,contexto)
    values ('00000000-0000-4000-8000-000000000002','2025-11-24',public.zx_test_png(),c);
    raise exception 'FALLO: propietario alterado';
  exception when insufficient_privilege then raise notice 'OK 08: propietario alterado bloqueado'; end;
  begin insert into public.firmas_jornada_diaria(firmada_en,fecha,firma_png,contexto)
    values ('2000-01-01','2025-11-24',public.zx_test_png(),c);
    raise exception 'FALLO: fecha de firma alterada';
  exception when insufficient_privilege then raise notice 'OK 09: fecha de firma alterada bloqueada'; end;
  begin perform public.zx_firma_contexto_v1('2025-11-25');
    raise exception 'FALLO: jornada abierta';
  exception when raise_exception then
    if sqlerrm<>'No hay jornadas completas para firmar' then raise; end if;
    raise notice 'OK 10: jornada abierta bloqueada';
  end;
  begin insert into public.firmas_jornada_diaria(fecha,firma_png,contexto)
    values ('2025-11-24','imagen falsa',c);
    raise exception 'FALLO: formato PNG';
  exception when check_violation then raise notice 'OK 11: formato incorrecto bloqueado'; end;
end $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","app_metadata":{"zentryx_usuario_id":"trabajador-b"},"is_anonymous":false}',false);
do $$ declare c jsonb; begin
  if (select count(*) from public.firmas_jornada_diaria)<>0 then raise exception 'FALLO: lectura cruzada'; end if;
  raise notice 'OK 12: lectura cruzada bloqueada';
  c:=public.zx_firma_contexto_v1('2025-11-24');
  if c->'jornadas'->0->>'id'<>'2' then raise exception 'FALLO: contexto cruzado'; end if;
  insert into public.firmas_jornada_diaria(fecha,firma_png,contexto) values ('2025-11-24',public.zx_test_png(),c);
  if (select count(*) from public.firmas_jornada_diaria)<>1 then raise exception 'FALLO: aislamiento B'; end if;
  raise notice 'OK 13: B guarda únicamente su firma';
end $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","user_metadata":{"zentryx_usuario_id":"trabajador-a"},"is_anonymous":false}',false);
do $$ begin
  if (select count(*) from public.firmas_jornada_diaria)<>0 then raise exception 'FALLO: metadatos de cliente'; end if;
  begin perform public.zx_firma_contexto_v1('2025-11-24');
    raise exception 'FALLO: contexto sin vínculo de servidor';
  exception when insufficient_privilege then raise notice 'OK 14: identidad aportada por cliente bloqueada'; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"zentryx_usuario_id":"trabajador-a"},"is_anonymous":true}',false);
do $$ begin
  if (select count(*) from public.firmas_jornada_diaria)<>0 then raise exception 'FALLO: identidad anónima'; end if;
  raise notice 'OK 15: identidad anónima bloqueada';
end $$;
reset role;

update public.fichajes set created_at='2025-11-24 17:05+01',modificado_en=now() where id=4;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"zentryx_usuario_id":"trabajador-a"},"is_anonymous":false}',false);
do $$ declare anterior jsonb; actual jsonb; begin
  select contexto into anterior from public.firmas_jornada_diaria;
  actual:=public.zx_firma_contexto_v1('2025-11-24');
  if anterior=actual then raise exception 'FALLO: modificación no detectada'; end if;
  raise notice 'OK 16: modificación detectada';
  begin insert into public.firmas_jornada_diaria(fecha,firma_png,contexto)
    values ('2025-11-24',public.zx_test_png(),anterior);
    raise exception 'FALLO: contexto antiguo';
  exception when raise_exception then
    if sqlerrm<>'Los registros han cambiado; revisa el día antes de firmar' then raise; end if;
    raise notice 'OK 17: contexto antiguo rechazado';
  end;
  insert into public.firmas_jornada_diaria(fecha,firma_png,contexto)
    values ('2025-11-24',public.zx_test_png(),actual);
  if (select count(*) from public.firmas_jornada_diaria)<>2 then raise exception 'FALLO: historial'; end if;
  raise notice 'OK 18: nueva firma conserva historial';
end $$;
reset role;
\echo '18 comprobaciones SQL correctas'
