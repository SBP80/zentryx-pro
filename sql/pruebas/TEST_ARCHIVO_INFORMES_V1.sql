\set ON_ERROR_STOP on
do $$ begin
  if current_database()<>'zx_archivo_test' or to_regclass('public.informes_semanales_archivo') is not null or exists(select 1 from pg_namespace where nspname='auth') then raise exception 'Solo base aislada vacía'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(auth.jwt()->>'sub','')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.jwt(), auth.uid() to authenticated;
\ir ../pendientes/SQL_ARCHIVO_INFORMES_V1.sql
set role service_role;
insert into public.informes_semanales_archivo(id,propietario,usuario_id,empresa_id,tipo,desde,hasta,destinatario,pdf) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','a','empresa-a','normales','2026-11-23','2026-11-27','demo@example.invalid',convert_to('%PDF-1.4 test A','UTF8')),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','b','empresa-a','extras','2026-11-20','2026-11-26','demo@example.invalid',convert_to('%PDF-1.4 test B','UTF8')),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','a','empresa-a','extras','2026-11-20','2026-11-26','demo@example.invalid',convert_to('%PDF-1.4 test C','UTF8'));
do $$ declare n int; begin
 if (select count(*) from public.informes_semanales_archivo)<>3 then raise exception 'FALLO 01';end if;
 raise notice 'OK 01: tres PDF reservados';
 if (select sha256 from public.informes_semanales_archivo where id='10000000-0000-4000-8000-000000000001')<>encode(sha256(convert_to('%PDF-1.4 test A','UTF8')),'hex') then raise exception 'FALLO 02';end if;
 raise notice 'OK 02: hash de los bytes originales';
 begin
 insert into public.informes_semanales_archivo(propietario,usuario_id,empresa_id,tipo,desde,hasta,destinatario,pdf)
 values ('00000000-0000-4000-8000-000000000001','a','empresa-a','normales','2026-11-23','2026-11-27','demo@example.invalid',convert_to('%PDF-1.4 test A','UTF8'));
 raise exception 'FALLO 03'; exception when unique_violation then raise notice 'OK 03: duplicado rechazado';end;
 begin
 insert into public.informes_semanales_archivo(propietario,usuario_id,empresa_id,tipo,desde,hasta,destinatario,pdf)
 values ('00000000-0000-4000-8000-000000000001','a','empresa-a','normales','2026-11-20','2026-11-26','demo@example.invalid',convert_to('%PDF-1.4 test D','UTF8'));
 raise exception 'FALLO 04';exception when check_violation then raise notice 'OK 04: periodo incorrecto rechazado';end;
 begin
 update public.informes_semanales_archivo set estado='enviado',comprobante='falso',enviado_en=now() where id='10000000-0000-4000-8000-000000000001';
 raise exception 'FALLO 05';exception when raise_exception then if sqlerrm<>'Transición de envío no permitida' then raise;end if;raise notice 'OK 05: no se salta reserva';end;
 update public.informes_semanales_archivo set estado='enviando' where id='10000000-0000-4000-8000-000000000001' and estado='preparado';get diagnostics n=row_count;
 if n<>1 then raise exception 'FALLO 06';end if;
 update public.informes_semanales_archivo set estado='enviando' where id='10000000-0000-4000-8000-000000000001' and estado='preparado';get diagnostics n=row_count;
 if n<>0 then raise exception 'FALLO 06';end if;raise notice 'OK 06: reserva no se repite';
 begin
 update public.informes_semanales_archivo set estado='enviado' where id='10000000-0000-4000-8000-000000000001';
 raise exception 'FALLO 07';exception when check_violation then raise notice 'OK 07: sin comprobante no figura enviado';end;
 update public.informes_semanales_archivo set estado='enviado',comprobante='correo-test-1' where id='10000000-0000-4000-8000-000000000001';
 if (select enviado_en from public.informes_semanales_archivo where id='10000000-0000-4000-8000-000000000001') is null then raise exception 'FALLO 08';end if;
 raise notice 'OK 08: fecha confirmada por servidor';
 begin update public.informes_semanales_archivo set pdf=convert_to('%PDF-1.4 alterado','UTF8');raise exception 'FALLO 09';exception when insufficient_privilege then raise notice 'OK 09: PDF no modificable por servicio';end;
 begin update public.informes_semanales_archivo set estado='enviando' where id='10000000-0000-4000-8000-000000000001';raise exception 'FALLO 10';exception when raise_exception then if sqlerrm<>'Transición de envío no permitida' then raise;end if;raise notice 'OK 10: enviado no vuelve a cola';end;
 update public.informes_semanales_archivo set estado='enviando' where id='10000000-0000-4000-8000-000000000002';
 update public.informes_semanales_archivo set estado='enviado',comprobante='whatsapp-test-2' where id='10000000-0000-4000-8000-000000000002';
 update public.informes_semanales_archivo set estado='enviando' where id='10000000-0000-4000-8000-000000000003';
 update public.informes_semanales_archivo set estado='incierto' where id='10000000-0000-4000-8000-000000000003';
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from public.informes_semanales_archivo;raise exception 'FALLO 11';exception when insufficient_privilege then raise notice 'OK 11: lectura anónima bloqueada';end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"zentryx_usuario_id":"a","zentryx_empresa_id":"empresa-a"},"is_anonymous":false}',false);
do $$ begin
 if (select count(*) from public.informes_semanales_archivo)<>1 then raise exception 'FALLO 12';end if;
 if (select id from public.informes_semanales_archivo)<>'10000000-0000-4000-8000-000000000001' then raise exception 'FALLO 12';end if;
 raise notice 'OK 12: solo PDF propio enviado; incierto oculto';
 if (select convert_from(pdf,'UTF8') from public.informes_semanales_archivo)<>'%PDF-1.4 test A' then raise exception 'FALLO 13';end if;raise notice 'OK 13: recuperación exacta';
 begin update public.informes_semanales_archivo set comprobante='falso';raise exception 'FALLO 14';exception when insufficient_privilege then raise notice 'OK 14: cliente no modifica comprobante';end;
 begin delete from public.informes_semanales_archivo;raise exception 'FALLO 15';exception when insufficient_privilege then raise notice 'OK 15: cliente no borra PDF';end;
 begin insert into public.informes_semanales_archivo default values;raise exception 'FALLO 16';exception when insufficient_privilege then raise notice 'OK 16: cliente no crea informe enviado';end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"zentryx_usuario_id":"a","zentryx_empresa_id":"otra"},"is_anonymous":false}',false);
do $$ begin if (select count(*) from public.informes_semanales_archivo)<>0 then raise exception 'FALLO 17';end if;raise notice 'OK 17: otra empresa no accede';end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","user_metadata":{"zentryx_usuario_id":"a","zentryx_empresa_id":"empresa-a"}}',false);
do $$ begin if (select count(*) from public.informes_semanales_archivo)<>0 then raise exception 'FALLO 18';end if;raise notice 'OK 18: identidad de cliente no autoriza';end $$;
reset role;
\echo '18 comprobaciones del archivo correctas'
