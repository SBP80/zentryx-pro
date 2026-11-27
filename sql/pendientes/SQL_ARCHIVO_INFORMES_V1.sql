-- BORRADOR. NO EJECUTAR EN PRODUCCIÓN.
-- Conserva el PDF original antes de contactar al proveedor.
-- El servidor, no el navegador, debe validar identidad, destinatario y resultado.
begin;

create table public.informes_semanales_archivo (
  id uuid primary key default gen_random_uuid(),
  propietario uuid not null,
  usuario_id text not null check (length(btrim(usuario_id)) between 1 and 200),
  empresa_id text not null check (length(btrim(empresa_id)) between 1 and 200),
  tipo text not null check (tipo in ('normales','extras')),
  desde date not null,
  hasta date not null,
  destinatario text not null check (length(btrim(destinatario)) between 1 and 320),
  pdf bytea not null check (octet_length(pdf) between 8 and 5242880 and substring(pdf from 1 for 5)=decode('255044462d','hex')),
  sha256 text generated always as (encode(sha256(pdf),'hex')) stored,
  estado text not null default 'preparado' check (estado in ('preparado','enviando','incierto','fallido','enviado')),
  creado_en timestamptz not null default clock_timestamp(),
  enviado_en timestamptz,
  comprobante text,
  constraint zx_archivo_periodo check (
    (tipo='normales' and extract(isodow from desde)=1 and hasta=desde+4)
    or (tipo='extras' and extract(isodow from desde)=5 and hasta=desde+6)
  ),
  constraint zx_archivo_comprobante check (
    (estado='enviado' and enviado_en is not null and length(btrim(coalesce(comprobante,'')))>0)
    or (estado<>'enviado' and enviado_en is null and comprobante is null)
  ),
  constraint zx_archivo_no_duplicado unique (empresa_id,usuario_id,tipo,desde,hasta,sha256)
);

create unique index zx_archivo_comprobante_unico on public.informes_semanales_archivo(tipo,comprobante)
  where comprobante is not null;
create index zx_archivo_busqueda on public.informes_semanales_archivo(propietario,tipo,desde,hasta)
  where estado='enviado';

alter table public.informes_semanales_archivo enable row level security;
revoke all on public.informes_semanales_archivo from public, anon, authenticated, service_role;
grant select on public.informes_semanales_archivo to authenticated;
grant select,insert on public.informes_semanales_archivo to service_role;
grant update(estado,comprobante,enviado_en) on public.informes_semanales_archivo to service_role;

create policy zx_archivo_lectura_propia
on public.informes_semanales_archivo for select to authenticated
using (
  estado='enviado'
  and propietario=(select auth.uid())
  and usuario_id=(select auth.jwt()->'app_metadata'->>'zentryx_usuario_id')
  and empresa_id=(select auth.jwt()->'app_metadata'->>'zentryx_empresa_id')
  and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
);

create function public.zx_archivo_transicion_v1() returns trigger
language plpgsql security invoker set search_path=''
as $$
begin
  if tg_op='INSERT' then
    if new.estado<>'preparado' or new.comprobante is not null or new.enviado_en is not null then
      raise exception 'Un informe nuevo debe estar preparado';
    end if;
    return new;
  end if;
  if old.estado='preparado' and new.estado='enviando' then
    return new;
  end if;
  if old.estado in ('enviando','incierto') and new.estado in ('enviado','fallido','incierto') then
    if new.estado='enviado' then
      new.enviado_en:=clock_timestamp();
    end if;
    return new;
  end if;
  raise exception 'Transición de envío no permitida';
end
$$;
revoke all on function public.zx_archivo_transicion_v1() from public,anon,authenticated;
create trigger zx_archivo_transicion
before insert or update on public.informes_semanales_archivo
for each row execute function public.zx_archivo_transicion_v1();

commit;
-- Contrato del futuro servicio de envío:
-- 1. Verificar Supabase Auth y correspondencia administrada de usuario y empresa.
-- 2. Guardar PDF exacto y destinatario resuelto por el servidor, no por el cliente.
-- 3. Reservar un único envío: UPDATE ... WHERE id=... AND estado='preparado'
--    RETURNING id. Solo quien recibe una fila puede llamar al proveedor.
-- 4. Usar id como clave de idempotencia si el proveedor la admite.
-- 5. Registrar comprobante únicamente tras aceptación real del proveedor.
--    Un fallo de red ambiguo es incierto, nunca enviado ni reintentado a ciegas.
-- 6. El listado devuelve metadatos de enviados; obtener PDF por id y comprobar hash.
-- 7. Las revisiones con distinto PDF requieren confirmación explícita de nuevo envío.
-- Pendiente: servicio autenticado, proveedor real, permisos administrativos y
-- política de conservación. No activar en el sistema actual sin esas pruebas.
