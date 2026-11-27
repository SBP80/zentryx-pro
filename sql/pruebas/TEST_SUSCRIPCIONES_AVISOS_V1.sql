\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'zx_avisos_test' or to_regclass('zx_avisos_privado.preferencias') is null or to_regclass('zx_avisos_privado.suscripciones') is not null then raise exception 'Solo base aislada de avisos';end if;
end $$;
\ir ../pendientes/SQL_SUSCRIPCIONES_AVISOS_V1.sql
set role service_role;
insert into zx_avisos_privado.suscripciones(endpoint,propietario,usuario_id,empresa_id,p256dh,auth_secret)
values('https://web.push.apple.com/prueba','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','empresa-a',repeat('A',87),repeat('B',22));
do $$ declare n int;begin
 if (select activa from zx_avisos_privado.suscripciones) then raise exception 'FALLO 01';end if;raise notice 'OK 01: desactivada por defecto';
 update zx_avisos_privado.suscripciones set activa=true;
 if (select count(*) from zx_avisos_privado.suscripciones where activa and vence_en>clock_timestamp())<>1 then raise exception 'FALLO 02';end if;raise notice 'OK 02: suscripción vigente';
 begin insert into zx_avisos_privado.suscripciones(endpoint,propietario,usuario_id,empresa_id,p256dh,auth_secret)
 values('https://web.push.apple.com/prueba','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','empresa-b',repeat('A',87),repeat('B',22));
 raise exception 'FALLO 03';exception when unique_violation then raise notice 'OK 03: endpoint no duplicado';end;
 begin update zx_avisos_privado.suscripciones set propietario='00000000-0000-4000-8000-000000000003';raise exception 'FALLO 04';exception when insufficient_privilege then raise notice 'OK 04: propietario inmutable';end;
 begin update zx_avisos_privado.suscripciones set usuario_id='00000000-0000-4000-8000-000000000004';raise exception 'FALLO 05';exception when insufficient_privilege then raise notice 'OK 05: trabajador inmutable';end;
 begin update zx_avisos_privado.suscripciones set empresa_id='empresa-b';raise exception 'FALLO 06';exception when insufficient_privilege then raise notice 'OK 06: empresa inmutable';end;
 begin update zx_avisos_privado.suscripciones set endpoint='https://web.push.apple.com/otro';raise exception 'FALLO 07';exception when insufficient_privilege then raise notice 'OK 07: endpoint inmutable';end;
 begin update zx_avisos_privado.suscripciones set auth_secret='falso';raise exception 'FALLO 08';exception when check_violation then raise notice 'OK 08: secreto incorrecto rechazado';end;
 update zx_avisos_privado.suscripciones set activa=false where endpoint='https://web.push.apple.com/prueba' and propietario='00000000-0000-4000-8000-000000000003' and usuario_id='00000000-0000-4000-8000-000000000004' and empresa_id='empresa-b';
 get diagnostics n=row_count;if n<>0 then raise exception 'FALLO 09';end if;raise notice 'OK 09: filtro de otra identidad no revoca';
 update zx_avisos_privado.suscripciones set activa=false where endpoint='https://web.push.apple.com/prueba' and propietario='00000000-0000-4000-8000-000000000001' and usuario_id='00000000-0000-4000-8000-000000000002' and empresa_id='empresa-a';
 get diagnostics n=row_count;if n<>1 then raise exception 'FALLO 10';end if;raise notice 'OK 10: revocación propia';
 begin update zx_avisos_privado.suscripciones set vence_en=clock_timestamp()+interval '60 days';raise exception 'FALLO 11';exception when check_violation then raise notice 'OK 11: duración limitada';end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from zx_avisos_privado.suscripciones;raise exception 'FALLO 12';exception when insufficient_privilege then raise notice 'OK 12: anónimo no lee suscripciones';end;
end $$;
reset role;
set role authenticated;
do $$ begin
 begin perform count(*) from zx_avisos_privado.suscripciones;raise exception 'FALLO 13';exception when insufficient_privilege then raise notice 'OK 13: cliente no lee claves';end;
 begin update zx_avisos_privado.suscripciones set activa=true;raise exception 'FALLO 14';exception when insufficient_privilege then raise notice 'OK 14: cliente no activa dispositivos';end;
end $$;
reset role;
\echo '14 comprobaciones SQL de suscripciones correctas'
