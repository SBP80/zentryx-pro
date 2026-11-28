-- Prueba temporal de cron, solo simulación. No envía ni reserva avisos.
-- Requiere pg_cron, http y la función zx-avisos-simulacion V1.
-- No usar pg_net para credenciales: permisos predeterminados de cola no privados.
begin;
do $setup$
declare fin timestamptz:=clock_timestamp()+interval '10 minutes'; id bigint;
begin
 if exists(select 1 from cron.job where jobname='zx-avisos-simulacion-v1') then raise exception 'Ya existe el programador';end if;
 if (select count(*) from vault.secrets where name='zx_avisos_cron_simulacion_v1')<>1 or exists(select 1 from zx_avisos_privado.preferencias where habilitado) then raise exception 'Configuracion no apta para simulacion';end if;
 select cron.schedule('zx-avisos-simulacion-v1','* * * * *',format($cmd$
do $run$
declare cfg jsonb; r extensions.http_response; datos jsonb; id bigint;
begin
 if clock_timestamp()>=%L::timestamptz or exists(select 1 from zx_avisos_privado.preferencias where habilitado) then
   select jobid into strict id from cron.job where jobname='zx-avisos-simulacion-v1';
   perform cron.alter_job(id,active=>false);
   return;
 end if;
 select decrypted_secret::jsonb into strict cfg from vault.decrypted_secrets where name='zx_avisos_cron_simulacion_v1';
 if coalesce(cfg->>'token','') !~ '^[a-f0-9]{64}$' then raise exception 'Configuracion no valida';end if;
 begin
  select * into r from extensions.http(row('POST','https://idtaamivqbiuxtjywuux.supabase.co/functions/v1/zx-avisos-simulacion',array[extensions.http_header('x-zx-cron-token',cfg->>'token')],'application/json','{}')::extensions.http_request);
  if r.status<>200 then raise exception 'HTTP no valido';end if;
  datos:=r.content::jsonb;
  if datos->>'modo' is distinct from 'simulacion' or datos->>'estado' is distinct from 'simulado' or datos->>'horario_completo' is distinct from 'true' or jsonb_typeof(datos->'avisos') is distinct from 'array' then raise exception 'Respuesta no valida';end if;
 exception when others then raise exception 'Fallo en simulacion HTTP';end;
end $run$;
$cmd$,fin)) into id;
end $setup$;
commit;
