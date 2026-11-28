-- SQL_AVISOS_DOBLE_V2. Solo después de validar en PostgreSQL aislado.
-- Amplía el registro existente. Las reservas V1 corresponden al intento 1.
begin;
alter table zx_avisos_privado.registro add column intento smallint not null default 1;
alter table zx_avisos_privado.registro add constraint registro_intento_check
 check (intento=1 or (intento=2 and tipo in ('entrada','inicio_comida','fin_comida','salida')));
alter table zx_avisos_privado.registro drop constraint registro_pkey,
 add constraint registro_pkey primary key (empresa_id,usuario_id,fecha,tipo,intento);

create function zx_avisos_privado.reservar(p_empresa text,p_usuario text,p_fecha date,p_tipo text,p_intento integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_intento is null or p_intento not in (1,2) or (p_intento=2 and p_tipo not in ('entrada','inicio_comida','fin_comida','salida')) then return false; end if;
 insert into zx_avisos_privado.registro(empresa_id,usuario_id,fecha,tipo,intento)
 select empresa_id,p_usuario,p_fecha,p_tipo,p_intento from zx_avisos_privado.preferencias
 where empresa_id=p_empresa and habilitado
 and (p_tipo in ('entrada','salida') or (p_tipo in ('inicio_comida','fin_comida') and avisar_comida)
 or (p_tipo='normales' and avisar_normales) or (p_tipo='extras' and avisar_extras))
 on conflict (empresa_id,usuario_id,fecha,tipo,intento) do nothing;
 get diagnostics n=row_count;
 return n=1;
end $$;

create function zx_avisos_privado.registrar(p_empresa text,p_usuario text,p_fecha date,p_tipo text,p_intento integer,p_estado text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_estado is null or p_estado not in ('aceptado','fallido','incierto') then raise exception 'Estado de aviso no válido'; end if;
 if p_intento is null or p_intento not in (1,2) then return false; end if;
 update zx_avisos_privado.registro set estado=p_estado,resuelto_en=clock_timestamp()
 where empresa_id=p_empresa and usuario_id=p_usuario and fecha=p_fecha and tipo=p_tipo and intento=p_intento and estado='reservado';
 get diagnostics n=row_count;
 return n=1;
end $$;

-- Mantener las firmas V1 y limitar sus operaciones al primer aviso.
create or replace function zx_avisos_privado.reservar(p_empresa text,p_usuario text,p_fecha date,p_tipo text)
returns boolean language sql security definer set search_path='' as $$
 select zx_avisos_privado.reservar(p_empresa,p_usuario,p_fecha,p_tipo,1)
$$;
create or replace function zx_avisos_privado.registrar(p_empresa text,p_usuario text,p_fecha date,p_tipo text,p_estado text)
returns boolean language sql security definer set search_path='' as $$
 select zx_avisos_privado.registrar(p_empresa,p_usuario,p_fecha,p_tipo,1,p_estado)
$$;
revoke all on function zx_avisos_privado.reservar(text,text,date,text,integer),zx_avisos_privado.registrar(text,text,date,text,integer,text) from public,anon,authenticated;
grant execute on function zx_avisos_privado.reservar(text,text,date,text,integer),zx_avisos_privado.registrar(text,text,date,text,integer,text) to service_role;
commit;
