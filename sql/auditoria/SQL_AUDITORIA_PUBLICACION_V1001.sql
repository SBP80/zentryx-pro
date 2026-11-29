-- V1001. Auditoría previa a publicación de Zentryx PRO.
-- SOLO LECTURA de catálogos y configuración de seguridad; no consulta filas de negocio.
-- Ejecutar independientemente en Producción y Pruebas. No concede ni revoca privilegios.
with relaciones as (
 select c.oid,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.reloptions
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p','v','m','f')
), roles as (select oid,rolname from pg_catalog.pg_roles where rolname in ('anon','authenticated')),
 permisos as (
 select r.relname as objeto,r.relkind as tipo,r.relrowsecurity as rls,r.relforcerowsecurity as rls_forzado,
 role.rolname as rol,
 (has_table_privilege(role.oid,r.oid,'SELECT') or has_any_column_privilege(role.oid,r.oid,'SELECT')) as lectura,
 (has_table_privilege(role.oid,r.oid,'INSERT') or has_any_column_privilege(role.oid,r.oid,'INSERT')) as insercion,
 (has_table_privilege(role.oid,r.oid,'UPDATE') or has_any_column_privilege(role.oid,r.oid,'UPDATE')) as edicion,
 has_table_privilege(role.oid,r.oid,'DELETE') as borrado,
 (select count(*)::int from pg_catalog.pg_policy p where p.polrelid=r.oid and (0=any(p.polroles) or role.oid=any(p.polroles))) as politicas_directas,
 (select count(*)::int from pg_catalog.pg_policy p where p.polrelid=r.oid and p.polpermissive and (0=any(p.polroles) or role.oid=any(p.polroles)) and (pg_get_expr(p.polqual,p.polrelid)='true' or pg_get_expr(p.polwithcheck,p.polrelid)='true')) as politicas_abiertas,
 coalesce('security_invoker=true'=any(r.reloptions),false) as vista_invocador
 from relaciones r cross join roles role
), funciones as (
 select p.proname as objeto,pg_get_function_identity_arguments(p.oid) as argumentos,
 p.prosecdef as security_definer,has_function_privilege('anon',p.oid,'EXECUTE') as anon,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f'
), columnas as (
 select r.relname as objeto,a.attname as columna,pg_catalog.format_type(a.atttypid,a.atttypmod) as tipo,
 a.attnotnull as no_nulo, a.attidentity as identidad,a.attgenerated as generada
 from relaciones r join pg_catalog.pg_attribute a on a.attrelid=r.oid
 where a.attnum>0 and not a.attisdropped
)
select jsonb_build_object('version',1,
 'relaciones',coalesce((select jsonb_agg(to_jsonb(p) order by objeto,rol) from permisos p),'[]'::jsonb),
 'funciones',coalesce((select jsonb_agg(to_jsonb(f) order by objeto,argumentos) from funciones f),'[]'::jsonb),
 'columnas',coalesce((select jsonb_agg(to_jsonb(c) order by objeto,columna) from columnas c),'[]'::jsonb)
) as auditoria;
