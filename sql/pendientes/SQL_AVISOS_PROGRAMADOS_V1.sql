-- SQL_AVISOS_PROGRAMADOS_V1. Pendiente de instalar en una base de pruebas.
-- Almacén privado de horarios y reserva de cada aviso. No modifica tablas actuales.
-- Solo servidor; no conceder acceso a clientes de la API.
begin;

create schema zx_avisos_privado;
revoke all on schema zx_avisos_privado from public, anon, authenticated;
grant usage on schema zx_avisos_privado to service_role;

create table zx_avisos_privado.preferencias (
  empresa_id text primary key check (length(btrim(empresa_id)) between 1 and 200),
  habilitado boolean not null default false,
  avisar_comida boolean not null default true,
  inicio_comida time(0) not null default '14:00',
  fin_comida time(0) not null default '15:00',
  avisar_normales boolean not null default true,
  informe_normales time(0) not null default '17:05',
  avisar_extras boolean not null default true,
  informe_extras time(0) not null default '17:05',
  margen_min integer not null default 0 check (margen_min between 0 and 60),
  revision bigint not null default 1,
  actualizado_en timestamptz not null default clock_timestamp(),
  actualizado_por uuid not null,
  constraint zx_avisos_comida check (not avisar_comida or inicio_comida<fin_comida),
  constraint zx_avisos_minutos check (
    extract(second from inicio_comida)=0 and extract(second from fin_comida)=0
    and extract(second from informe_normales)=0 and extract(second from informe_extras)=0
    and inicio_comida<'24:00' and fin_comida<'24:00' and informe_normales<'24:00' and informe_extras<'24:00'
  )
);
create table zx_avisos_privado.registro (
  empresa_id text not null references zx_avisos_privado.preferencias(empresa_id),
  usuario_id text not null check(length(btrim(usuario_id)) between 1 and 200),
  fecha date not null,
  tipo text not null check(tipo in ('entrada','inicio_comida','fin_comida','salida','normales','extras')),
  estado text not null default 'reservado' check(estado in ('reservado','aceptado','fallido','incierto')),
  reservado_en timestamptz not null default clock_timestamp(),
  resuelto_en timestamptz,
  primary key (empresa_id,usuario_id,fecha,tipo),
  check ((estado='reservado' and resuelto_en is null) or (estado<>'reservado' and resuelto_en is not null)),
  check (tipo<>'normales' or extract(isodow from fecha)=5),
  check (tipo<>'extras' or extract(isodow from fecha)=4)
);

alter table zx_avisos_privado.preferencias enable row level security;
alter table zx_avisos_privado.registro enable row level security;
revoke all on all tables in schema zx_avisos_privado from public,anon,authenticated,service_role;
grant select,insert on zx_avisos_privado.preferencias to service_role;
grant update(habilitado,avisar_comida,inicio_comida,fin_comida,avisar_normales,informe_normales,avisar_extras,informe_extras,margen_min,actualizado_por) on zx_avisos_privado.preferencias to service_role;
grant select on zx_avisos_privado.registro to service_role;

create function zx_avisos_privado.actualizar_revision() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.revision:=old.revision+1;
  new.actualizado_en:=clock_timestamp();
  return new;
end $$;
create trigger zx_avisos_revision before update on zx_avisos_privado.preferencias
for each row execute function zx_avisos_privado.actualizar_revision();
revoke all on function zx_avisos_privado.actualizar_revision() from public,anon,authenticated;

-- El servidor dispone solo de estas operaciones de escritura sobre el registro.
-- No existe una operación que elimine una reserva o reactive un aviso ya procesado.
-- SECURITY DEFINER se limita al esquema privado y a service_role.
-- Las llamadas no se exponen directamente a trabajadores.
create function zx_avisos_privado.reservar(p_empresa text,p_usuario text,p_fecha date,p_tipo text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into zx_avisos_privado.registro(empresa_id,usuario_id,fecha,tipo)
  select empresa_id,p_usuario,p_fecha,p_tipo from zx_avisos_privado.preferencias
  where empresa_id=p_empresa and habilitado
    and (p_tipo in ('entrada','salida')
      or (p_tipo in ('inicio_comida','fin_comida') and avisar_comida)
      or (p_tipo='normales' and avisar_normales)
      or (p_tipo='extras' and avisar_extras))
  on conflict (empresa_id,usuario_id,fecha,tipo) do nothing;
  get diagnostics n=row_count;
  return n=1;
end $$;
create function zx_avisos_privado.registrar(p_empresa text,p_usuario text,p_fecha date,p_tipo text,p_estado text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  if p_estado is null or p_estado not in ('aceptado','fallido','incierto') then raise exception 'Estado de aviso no válido';end if;
  update zx_avisos_privado.registro set estado=p_estado,resuelto_en=clock_timestamp()
  where empresa_id=p_empresa and usuario_id=p_usuario and fecha=p_fecha and tipo=p_tipo and estado='reservado';
  get diagnostics n=row_count;
  return n=1;
end $$;
revoke all on function zx_avisos_privado.reservar(text,text,date,text),zx_avisos_privado.registrar(text,text,date,text,text) from public,anon,authenticated;
grant execute on function zx_avisos_privado.reservar(text,text,date,text),zx_avisos_privado.registrar(text,text,date,text,text) to service_role;

commit;
-- Antes de activar: servidor autenticado, autorización administrativa verificada,
-- lecturas recientes de jornadas, suscripción de dispositivos y prueba de entrega.
-- Mantener habilitado=false hasta completar esas comprobaciones.
