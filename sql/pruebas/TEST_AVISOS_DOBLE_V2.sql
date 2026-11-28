\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'zx_avisos_test' then raise exception 'Solo base aislada'; end if;
end $$;
\ir ../pendientes/SQL_AVISOS_DOBLE_V2.sql
set role service_role;
do $$
declare t text;
begin
 if (select count(*) from zx_avisos_privado.registro where intento<>1)<>0 then raise exception 'FALLO migracion';end if;
 if (select estado from zx_avisos_privado.registro where empresa_id='empresa-a' and usuario_id='a' and fecha='2026-11-27' and tipo='entrada' and intento=1)<>'aceptado' then raise exception 'FALLO historial';end if;
 raise notice 'OK V2 01: historial conservado';
 update zx_avisos_privado.preferencias set avisar_comida=true where empresa_id='empresa-a';
 foreach t in array array['entrada','inicio_comida','fin_comida','salida'] loop
  if not zx_avisos_privado.reservar('empresa-a','doble','2026-11-27',t,1) then raise exception 'FALLO primero %',t;end if;
  if not zx_avisos_privado.reservar('empresa-a','doble','2026-11-27',t,2) then raise exception 'FALLO segundo %',t;end if;
  if zx_avisos_privado.reservar('empresa-a','doble','2026-11-27',t,1) or zx_avisos_privado.reservar('empresa-a','doble','2026-11-27',t,2) or zx_avisos_privado.reservar('empresa-a','doble','2026-11-27',t,3) then raise exception 'FALLO duplicado %',t;end if;
  if not zx_avisos_privado.registrar('empresa-a','doble','2026-11-27',t,'aceptado') then raise exception 'FALLO firma anterior';end if;
  if (select estado from zx_avisos_privado.registro where empresa_id='empresa-a' and usuario_id='doble' and fecha='2026-11-27' and tipo=t and intento=2)<>'reservado' then raise exception 'FALLO aislamiento segundo';end if;
  if not zx_avisos_privado.registrar('empresa-a','doble','2026-11-27',t,2,'incierto') then raise exception 'FALLO segundo resultado';end if;
  if zx_avisos_privado.registrar('empresa-a','doble','2026-11-27',t,2,'aceptado') then raise exception 'FALLO resultado definitivo';end if;
 end loop;
 raise notice 'OK V2 02: cuatro acciones, dos reservas independientes, sin tercera ni modificación final';
 if zx_avisos_privado.reservar('empresa-b','doble','2026-11-27','entrada',2) then raise exception 'FALLO empresa desactivada';end if;
 update zx_avisos_privado.preferencias set avisar_comida=false where empresa_id='empresa-a';
 if zx_avisos_privado.reservar('empresa-a','otro','2026-11-27','inicio_comida',2) then raise exception 'FALLO comida desactivada';end if;
 raise notice 'OK V2 03: controles de activación conservados';
 if zx_avisos_privado.reservar('empresa-a','doble','2026-11-27','normales',2) or zx_avisos_privado.reservar('empresa-a','doble','2026-11-26','extras',2) then raise exception 'FALLO documentos dobles';end if;
 if not zx_avisos_privado.reservar('empresa-a','doble','2026-11-27','normales') then raise exception 'FALLO documento V1';end if;
 raise notice 'OK V2 04: documentos solo un aviso';
end $$;
reset role;
set role authenticated;
do $$ begin
 begin perform zx_avisos_privado.reservar('empresa-a','doble','2026-11-27','entrada',2);raise exception 'FALLO permiso';exception when insufficient_privilege then raise notice 'OK V2 05: cliente bloqueado';end;
 begin perform zx_avisos_privado.registrar('empresa-a','doble','2026-11-27','entrada',2,'aceptado');raise exception 'FALLO permiso';exception when insufficient_privilege then raise notice 'OK V2 06: cliente no registra';end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from zx_avisos_privado.registro;raise exception 'FALLO lectura';exception when insufficient_privilege then raise notice 'OK V2 07: anónimo sin lectura';end;
end $$;
reset role;
\echo '7 grupos de comprobaciones V2 correctos'
