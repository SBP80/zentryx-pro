-- SQL_SUSCRIPCIONES_AVISOS_V1. Pendiente de instalar. Requiere SQL_AVISOS_PROGRAMADOS_V1.
-- No modifica public.usuarios_dispositivos, ni los accesos actuales.
begin;
create table zx_avisos_privado.suscripciones (
 endpoint text primary key check (length(endpoint) between 20 and 2048 and octet_length(endpoint)=length(endpoint) and endpoint like 'https://%'),
 propietario uuid not null,
 usuario_id uuid not null,
 empresa_id text not null check(length(btrim(empresa_id)) between 1 and 200),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
 auth_secret text not null check(auth_secret ~ '^[A-Za-z0-9_-]{22}$'),
 activa boolean not null default false,
 actualizado_en timestamptz not null default clock_timestamp(),
 vence_en timestamptz not null default (clock_timestamp()+interval '30 days'),
 check(vence_en<=actualizado_en+interval '31 days')
);
create index zx_suscripciones_usuario on zx_avisos_privado.suscripciones(empresa_id,usuario_id,propietario) where activa;
alter table zx_avisos_privado.suscripciones enable row level security;
revoke all on zx_avisos_privado.suscripciones from public,anon,authenticated,service_role;
grant select,insert on zx_avisos_privado.suscripciones to service_role;
grant update(p256dh,auth_secret,activa,actualizado_en,vence_en) on zx_avisos_privado.suscripciones to service_role;
-- Los datos de propietario, usuario, empresa y endpoint no se reasignan.
-- El servidor debe comprobar identidad y pertenencia antes de cada operación.
-- No se habilita el envío por instalar esta tabla.
commit;
