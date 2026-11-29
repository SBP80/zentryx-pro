-- Avisos de transferencias V1001. Candidato sin instalar. No ejecutar en producción.
-- Extiende el registro privado existente; conserva las claves de avisos laborales.
-- Un código de evento vehiculo_transferido:<uuid> identifica una única transferencia.
-- No concede permisos, no habilita avisos, no envía notificaciones.
do $pre$
begin
 if not exists(select 1 from pg_constraint where conrelid='zx_avisos_privado.registro'::regclass
  and conname='registro_pkey' and pg_get_constraintdef(oid)='PRIMARY KEY (empresa_id, usuario_id, fecha, tipo, intento)')
 or not exists(select 1 from pg_constraint where conrelid='zx_avisos_privado.registro'::regclass
  and conname='registro_tipo_check' and pg_get_constraintdef(oid)='CHECK ((tipo = ANY (ARRAY[''entrada''::text, ''inicio_comida''::text, ''fin_comida''::text, ''salida''::text, ''normales''::text, ''extras''::text])))')
 then raise exception 'Registro de avisos distinto de la version comprobada';end if;
 if exists(select 1 from (values ('public.vehiculos_auditoria'),('public.transferencias_vehiculos'),('public.usuarios'),('zx_avisos_privado.registro'),('zx_avisos_privado.preferencias')) t(nombre)
  left join pg_class c on c.oid=to_regclass(t.nombre)
  where c.oid is null or not c.relrowsecurity or exists(select 1 from (values ('anon'),('authenticated')) r(rol)
   where has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 then raise exception using errcode='42501',message='Fuentes de avisos no protegidas';end if;
end $pre$;
alter table zx_avisos_privado.registro drop constraint registro_tipo_check;
alter table zx_avisos_privado.registro add constraint registro_tipo_check
 check(tipo in ('entrada','inicio_comida','fin_comida','salida','normales','extras')
  or tipo ~ '^vehiculo_transferido:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
-- Un solo aviso por operación incluso si se modificase posteriormente la fecha.
create unique index zx_registro_transferencia_unica on zx_avisos_privado.registro(tipo)
 where tipo like 'vehiculo_transferido:%';
create function zx_avisos_privado.reservar_transferencia(p_operacion uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog,pg_temp as $func$
declare n integer;
begin
 if p_operacion is null then return false;end if;
 insert into zx_avisos_privado.registro(empresa_id,usuario_id,fecha,tipo,intento)
 select t.empresa_id,t.usuario_nuevo_id,(t.confirmado_at at time zone 'Europe/Madrid')::date,
  'vehiculo_transferido:'||t.id::text,1
 from public.transferencias_vehiculos t
 join public.vehiculos_auditoria a on a.id=t.id and a.accion='transferir_vehiculo' and a.vehiculo_id=t.vehiculo_id
  and a.datos->>'empresa_id'=t.empresa_id and a.datos->>'operacion_id'=t.id::text
  and a.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and a.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
  and a.datos->>'uso_anterior_id'=t.uso_anterior_id::text and a.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join public.usuarios u on u.id::text=t.usuario_nuevo_id and u.empresa_id=t.empresa_id
 join zx_avisos_privado.preferencias p on p.empresa_id=t.empresa_id
 where t.id=p_operacion and t.estado='confirmada' and t.uso_nuevo_id is not null
  and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
  and u.activo and lower(btrim(u.estado))='activo' and lower(btrim(coalesce(u.rol,''))) not in ('','invitado')
  and p.habilitado
 on conflict do nothing;
 get diagnostics n=row_count;
 return n=1;
end $func$;
revoke all on function zx_avisos_privado.reservar_transferencia(uuid) from public,anon,authenticated;
