-- Zentryx PRO - Diagnóstico de permisos V1001.
-- SELECT exclusivo del catálogo. No lee filas de negocio, no cambia permisos.
-- Parámetro $1 = nombre del esquema. Examina anon y authenticated por separado.
-- Los resultados describen permisos y políticas, NO acreditan acceso por HTTP.
WITH objetos AS (
 SELECT c.oid,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relowner,c.reloptions,n.oid AS esquema_oid,n.nspname
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname=$1 AND c.relkind IN ('r','p','v','m')
), roles AS (
 SELECT oid,rolname,rolbypassrls,rolsuper FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated')
), operaciones(accion,codigo) AS (
 VALUES ('SELECT','r'),('INSERT','a'),('UPDATE','w'),('DELETE','d')
), permisos AS (
 SELECT o.*,r.rolname,r.oid AS rol_oid,r.rolbypassrls,r.rolsuper,a.accion,a.codigo,
 pg_catalog.has_schema_privilege(r.oid,o.esquema_oid,'USAGE') AS uso_esquema,
 pg_catalog.has_table_privilege(r.oid,o.oid,a.accion) AS permiso_tabla,
 CASE WHEN a.accion IN ('SELECT','INSERT','UPDATE')
 THEN pg_catalog.has_any_column_privilege(r.oid,o.oid,a.accion) ELSE false END AS permiso_columna
 FROM objetos o CROSS JOIN roles r CROSS JOIN operaciones a
 WHERE o.relkind IN ('r','p') OR a.accion='SELECT'
), politicas AS (
 SELECT x.*,
 (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid=x.oid AND p.polcmd::text IN (x.codigo,'*') AND p.polpermissive
 AND EXISTS(SELECT 1 FROM unnest(p.polroles) rr(rol) WHERE CASE WHEN rr.rol=0 THEN true ELSE pg_catalog.pg_has_role(x.rol_oid,rr.rol,'USAGE') END)) AS permisivas,
 (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid=x.oid AND p.polcmd::text IN (x.codigo,'*') AND NOT p.polpermissive
 AND EXISTS(SELECT 1 FROM unnest(p.polroles) rr(rol) WHERE CASE WHEN rr.rol=0 THEN true ELSE pg_catalog.pg_has_role(x.rol_oid,rr.rol,'USAGE') END)) AS restrictivas,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=x.oid AND p.polcmd::text IN (x.codigo,'*') AND p.polpermissive
 AND EXISTS(SELECT 1 FROM unnest(p.polroles) rr(rol) WHERE CASE WHEN rr.rol=0 THEN true ELSE pg_catalog.pg_has_role(x.rol_oid,rr.rol,'USAGE') END)
 AND CASE x.accion
 WHEN 'INSERT' THEN coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true'
 WHEN 'UPDATE' THEN coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true' AND coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true'
 ELSE coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true' END) AS incondicional
 FROM permisos x
)
SELECT nspname AS esquema,relname AS objeto,relkind AS tipo,rolname AS rol,accion,relrowsecurity AS rls,
 uso_esquema,permiso_tabla,permiso_columna,permisivas,restrictivas,incondicional,
 CASE
 WHEN NOT uso_esquema OR NOT (permiso_tabla OR permiso_columna) THEN 'SIN_PERMISO'
 WHEN relkind='m' THEN 'VISTA_MATERIALIZADA_REVISAR'
 WHEN relkind='v' AND coalesce('security_invoker=true'=ANY(reloptions),false) THEN 'VISTA_INVOCADOR_REVISAR'
 WHEN relkind='v' THEN 'VISTA_DEFINIDOR_REVISAR'
 WHEN NOT relrowsecurity THEN 'RLS_DESACTIVADA'
 WHEN rolbypassrls OR rolsuper OR (pg_catalog.pg_has_role(rol_oid,relowner,'USAGE') AND NOT relforcerowsecurity) THEN 'RLS_NO_APLICA_AL_ROL'
 WHEN permisivas=0 THEN 'RLS_SIN_POLITICA_PERMISIVA'
 WHEN incondicional AND restrictivas=0 THEN 'POLITICA_INCONDICIONAL'
 ELSE 'POLITICA_REVISAR'
 END AS diagnostico
FROM politicas ORDER BY objeto,rol,accion;
