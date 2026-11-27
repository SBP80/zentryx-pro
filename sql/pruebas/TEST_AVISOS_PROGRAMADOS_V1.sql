\set ON_ERROR_STOP on
do $$ begin
  if current_database()<>'zx_avisos_test' or exists(select 1 from pg_namespace where nspname='zx_avisos_privado') then raise exception 'Solo base aislada vacía';end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
\ir ../pendientes/SQL_AVISOS_PROGRAMADOS_V1.sql

set role service_role;
insert into zx_avisos_privado.preferencias(empresa_id,actualizado_por) values
 ('empresa-a','00000000-0000-4000-8000-000000000001'),
 ('empresa-b','00000000-0000-4000-8000-000000000002');
do $$ begin
 if (select habilitado from zx_avisos_privado.preferencias where empresa_id='empresa-a')<>false then raise exception 'FALLO 01';end if;
 raise notice 'OK 01: desactivado por defecto';
 if zx_avisos_privado.reservar('empresa-a','a','2026-11-27','entrada') then raise exception 'FALLO 02';end if;
 raise notice 'OK 02: no reserva con avisos desactivados';
 update zx_avisos_privado.preferencias set habilitado=true,margen_min=5 where empresa_id='empresa-a';
 if (select revision from zx_avisos_privado.preferencias where empresa_id='empresa-a')<>2 then raise exception 'FALLO 03';end if;
 raise notice 'OK 03: revisión incrementada';
 if (select habilitado from zx_avisos_privado.preferencias where empresa_id='empresa-b') then raise exception 'FALLO 04';end if;
 raise notice 'OK 04: empresas independientes';
 begin update zx_avisos_privado.preferencias set margen_min=61 where empresa_id='empresa-a';
 raise exception 'FALLO 05';exception when check_violation then raise notice 'OK 05: margen fuera de rango bloqueado';end;
 begin update zx_avisos_privado.preferencias set fin_comida='13:00' where empresa_id='empresa-a';
 raise exception 'FALLO 06';exception when check_violation then raise notice 'OK 06: orden comida comprobado';end;
 begin update zx_avisos_privado.preferencias set inicio_comida='14:00:30' where empresa_id='empresa-a';
 raise exception 'FALLO 07';exception when check_violation then raise notice 'OK 07: precisión en minutos';end;
 if not zx_avisos_privado.reservar('empresa-a','a','2026-11-27','entrada') then raise exception 'FALLO 08';end if;
 if zx_avisos_privado.reservar('empresa-a','a','2026-11-27','entrada') then raise exception 'FALLO 08';end if;
 raise notice 'OK 08: reserva única';
 if not zx_avisos_privado.reservar('empresa-a','b','2026-11-27','entrada') then raise exception 'FALLO 09';end if;
 raise notice 'OK 09: trabajadores independientes';
 if not zx_avisos_privado.registrar('empresa-a','a','2026-11-27','entrada','aceptado') then raise exception 'FALLO 10';end if;
 if zx_avisos_privado.registrar('empresa-a','a','2026-11-27','entrada','incierto') then raise exception 'FALLO 10';end if;
 raise notice 'OK 10: resultado final no modificable';
 if zx_avisos_privado.reservar('empresa-a','a','2026-11-27','entrada') then raise exception 'FALLO 11';end if;
 raise notice 'OK 11: aviso aceptado no se repite';
 if not zx_avisos_privado.registrar('empresa-a','b','2026-11-27','entrada','incierto') then raise exception 'FALLO 12';end if;
 if zx_avisos_privado.reservar('empresa-a','b','2026-11-27','entrada') then raise exception 'FALLO 12';end if;
 raise notice 'OK 12: resultado incierto no se repite';
 begin perform zx_avisos_privado.reservar('empresa-a','a','2026-11-26','normales');raise exception 'FALLO 13';exception when check_violation then raise notice 'OK 13: normales solo viernes';end;
 begin perform zx_avisos_privado.reservar('empresa-a','a','2026-11-27','extras');raise exception 'FALLO 14';exception when check_violation then raise notice 'OK 14: extras solo jueves';end;
 update zx_avisos_privado.preferencias set avisar_comida=false where empresa_id='empresa-a';
 if zx_avisos_privado.reservar('empresa-a','a','2026-11-27','inicio_comida') then raise exception 'FALLO 15';end if;
 raise notice 'OK 15: canal desactivado no se reserva';
 begin delete from zx_avisos_privado.registro;raise exception 'FALLO 16';exception when insufficient_privilege then raise notice 'OK 16: servicio no puede borrar reservas';end;
 begin update zx_avisos_privado.registro set estado='reservado';raise exception 'FALLO 17';exception when insufficient_privilege then raise notice 'OK 17: servicio no modifica resultados directamente';end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from zx_avisos_privado.preferencias;raise exception 'FALLO 18';exception when insufficient_privilege then raise notice 'OK 18: lectura anónima bloqueada';end;
end $$;
reset role;
set role authenticated;
do $$ begin
 begin perform zx_avisos_privado.reservar('empresa-a','a','2026-11-27','salida');raise exception 'FALLO 19';exception when insufficient_privilege then raise notice 'OK 19: cliente no reserva avisos';end;
 begin update zx_avisos_privado.preferencias set habilitado=true;raise exception 'FALLO 20';exception when insufficient_privilege then raise notice 'OK 20: cliente no activa avisos';end;
end $$;
reset role;
\echo '20 comprobaciones de almacenamiento de avisos correctas'
