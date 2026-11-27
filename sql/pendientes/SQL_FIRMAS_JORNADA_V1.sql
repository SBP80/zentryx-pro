-- SQL_FIRMAS_JORNADA_V1 — BORRADOR. NO EJECUTAR EN PRODUCCIÓN.
-- Requiere validación en una base de pruebas y vinculación de Supabase Auth
-- con usuarios de Zentryx por un administrador de confianza.
-- No modifica ninguna tabla ni regla existente.
begin;

create table public.firmas_jornada_diaria (
  id uuid primary key default gen_random_uuid(),
  propietario uuid not null default auth.uid(),
  usuario_id text not null default (auth.jwt()->'app_metadata'->>'zentryx_usuario_id'),
  fecha date not null,
  firma_png text not null,
  contexto jsonb not null,
  firmada_en timestamptz not null default clock_timestamp(),
  constraint zx_firma_dia_laborable check (extract(isodow from fecha) between 1 and 5),
  constraint zx_firma_png check (
    length(firma_png) between 50 and 350000
    and firma_png ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$'
  ),
  constraint zx_firma_contexto check (jsonb_typeof(contexto) = 'object' and pg_column_size(contexto) <= 262144)
);

create index firmas_jornada_diaria_propietario_fecha_idx
  on public.firmas_jornada_diaria (propietario, fecha, firmada_en desc);

alter table public.firmas_jornada_diaria enable row level security;

revoke all on public.firmas_jornada_diaria from public, anon, authenticated;
grant select on public.firmas_jornada_diaria to authenticated;
grant insert (fecha, firma_png, contexto) on public.firmas_jornada_diaria to authenticated;

create policy firma_jornada_leer_propia
on public.firmas_jornada_diaria for select to authenticated
using (
  propietario = (select auth.uid())
  and usuario_id = (select auth.jwt()->'app_metadata'->>'zentryx_usuario_id')
  and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false'
);

create policy firma_jornada_insertar_propia
on public.firmas_jornada_diaria for insert to authenticated
with check (
  propietario = (select auth.uid())
  and usuario_id = (select auth.jwt()->'app_metadata'->>'zentryx_usuario_id')
  and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false'
);

-- No se concede UPDATE ni DELETE al cliente. Una nueva firma conserva la anterior.
-- El identificador del trabajador procede únicamente de app_metadata administrada
-- por el servidor, no de localStorage ni de user_metadata.
-- La fecha de firma y el propietario tampoco pueden ser enviados por el cliente.

create function public.zx_firma_contexto_v1(p_fecha date)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid text := auth.jwt()->'app_metadata'->>'zentryx_usuario_id';
  resultado jsonb;
begin
  if auth.uid() is null or nullif(uid,'') is null
      or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise exception 'Autenticación de firma requerida' using errcode = '42501';
  end if;
  if p_fecha is null or extract(isodow from p_fecha) not between 1 and 5
      or p_fecha > (clock_timestamp() at time zone 'Europe/Madrid')::date then
    raise exception 'Fecha no válida para firmar';
  end if;
  -- Una única consulta produce la copia de los datos que el trabajador revisará.
  with j as (
    select id, estado, entrada, salida, segundos_objetivo, minutos_objetivo,
           segundos_trabajados, minutos_trabajados, es_festivo, tipo_festivo,
           tipo_ausencia, config_hora_entrada, config_hora_salida
    from public.jornadas
    where usuario_id = uid and fecha = p_fecha
  ), f as (
    select f.id, f.jornada_id, f.tipo, f.created_at, f.modificado_en
    from public.fichajes f join j on j.id=f.jornada_id
    where f.usuario_id = uid
  )
  select case when count(*)=0 or bool_or(
    j.estado is distinct from 'cerrada'
    or j.entrada is null or j.salida is null or j.salida < j.entrada
    or not exists(select 1 from f where f.jornada_id=j.id and f.tipo='entrada')
    or not exists(select 1 from f where f.jornada_id=j.id and f.tipo='salida')
  ) then null else jsonb_build_object(
    'version',1,'fecha',p_fecha,
    'jornadas',jsonb_agg(to_jsonb(j) order by j.id),
    'fichajes',coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from f),'[]'::jsonb)
  ) end into resultado from j;
  if resultado is null then raise exception 'No hay jornadas completas para firmar'; end if;
  return resultado;
end
$$;

revoke all on function public.zx_firma_contexto_v1(date) from public, anon, authenticated;
grant execute on function public.zx_firma_contexto_v1(date) to authenticated;

create function public.zx_firma_validar_contexto_v1()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.contexto is distinct from public.zx_firma_contexto_v1(new.fecha) then
    raise exception 'Los registros han cambiado; revisa el día antes de firmar';
  end if;
  return new;
end
$$;

revoke all on function public.zx_firma_validar_contexto_v1() from public, anon, authenticated;
create trigger zx_firma_validar_contexto
before insert on public.firmas_jornada_diaria
for each row execute function public.zx_firma_validar_contexto_v1();

commit;

-- Pendiente antes de habilitar el cliente:
-- 1. Crear cuentas de prueba verificadas y vincular cada una con su trabajador
--    mediante app_metadata asignada por el administrador, nunca por el cliente.
-- 2. Mostrar y validar la copia exacta del contexto antes de aceptar la firma.
-- 3. Probar sin acceso, acceso propio, acceso cruzado, intento de editar/borrar,
--    intento de falsear propietario o fecha de firma, contexto obsoleto y
--    sesiones expiradas. Revisar también PNG real y conservación de revisiones.
-- 4. Resolver la protección de los registros de origen antes de considerar
--    este flujo un registro oficial firmado; una firma no prueba por sí sola
--    que los datos de origen sean correctos.
-- 5. No habilitar migración de firmas locales sin revisión y confirmación.
