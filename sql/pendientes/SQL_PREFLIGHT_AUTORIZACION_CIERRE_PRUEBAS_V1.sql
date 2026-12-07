-- Solo lectura. Comparar catálogos antes y después del ensayo o la instalación autorizada.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;

SELECT current_user AS operador, session_user AS operador_sesion, current_setting('server_version_num') AS version,
  to_regclass('zx_fichaje_retos_prueba.retos') IS NOT NULL AS marcador_pruebas,
  NOT row_security_active('public.config_empresa') AND count(*) = 1
    AND bool_and(empresa_id = 'allcalor-pruebas') IS TRUE AS empresa_pruebas,
  to_regnamespace('zx_fichaje_cierre_privado') IS NOT NULL AS esquema_cierre,
  to_regrole('zx_fichaje_cierre_transaccional_prueba') IS NOT NULL AS rol_cierre_transaccional,
  (SELECT rolcreaterole OR rolsuper FROM pg_roles WHERE rolname = current_user) AS puede_crear_roles,
  has_database_privilege(current_database(), 'CREATE') AS puede_crear_esquema
FROM public.config_empresa;

SELECT r.rolname, r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolreplication,
  ARRAY(SELECT format('%s → %s por %s: ADMIN=%s SET=%s INHERIT=%s', m.roleid::regrole, m.member::regrole,
    m.grantor::regrole, m.admin_option, m.set_option, m.inherit_option)
    FROM pg_auth_members m WHERE r.oid IN (m.roleid, m.member) ORDER BY m.oid) AS membresias
FROM pg_roles r WHERE r.rolname LIKE 'zx!_fichaje!_%' ESCAPE '!' OR r.rolname ~* '(cierre|salida|liquidaci)'
ORDER BY r.rolname;

WITH tablas(nombre) AS (VALUES ('public.jornadas'), ('public.fichajes'), ('public.horas_extra_pro'))
SELECT t.nombre, c.relowner::regrole AS propietario, pg_has_role(c.relowner, 'USAGE') AS puede_gestionar_politicas,
  c.relkind, c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forzada,
  EXISTS (SELECT FROM pg_inherits WHERE inhparent = c.oid OR inhrelid = c.oid) AS herencia,
  CASE WHEN c.oid IS NOT NULL THEN pg_get_serial_sequence(t.nombre, 'id') END AS secuencia_id,
  CASE WHEN c.oid IS NOT NULL THEN has_sequence_privilege(to_regrole('zx_fichaje_cierre_transaccional_prueba'),
    pg_get_serial_sequence(t.nombre, 'id')::regclass, 'USAGE') END AS cierre_usa_secuencia,
  ARRAY(SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = c.oid AND i.indisvalid AND i.indisunique
    AND i.indimmediate AND i.indisready ORDER BY i.indexrelid) AS indices_unicos,
  ARRAY(SELECT format('%I %s%s', a.attname, format_type(a.atttypid, a.atttypmod),
    CASE WHEN a.attgenerated <> '' THEN ' GENERATED ' || pg_get_expr(d.adbin, d.adrelid) ELSE '' END)
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum) AS columnas
FROM tablas t LEFT JOIN pg_class c ON c.oid = to_regclass(t.nombre) ORDER BY t.nombre;

WITH firmas(firma) AS (VALUES ('zx_identidad_privada.contexto_empresa(uuid)'), ('zx_fichaje_apertura_privada.cuenta()'),
  ('zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'), ('zx_fichaje_cierre_privado.lecturas_completas()'))
SELECT f.firma, p.proowner::regrole AS propietario, p.prosecdef AS definer,
  has_schema_privilege(p.pronamespace, 'USAGE WITH GRANT OPTION') AS puede_conceder_uso,
  has_function_privilege(p.oid, 'EXECUTE WITH GRANT OPTION') AS puede_conceder_exec,
  p.proacl::text AS acl,
  CASE WHEN f.firma = 'zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)' THEN
    p.prosecdef AND p.proowner = to_regrole('zx_fichaje_cotejo_apertura_prueba')
    AND pg_has_role(session_user, current_user::regrole, 'SET')
    AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND p.proacl IS NOT NULL AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) WHERE grantee = 0)
    AND NOT pg_has_role(p.proowner, 'SET,USAGE')
    AND EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = p.proowner AND m.member = current_user::regrole
      AND m.grantor <> m.member AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)
    AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = p.proowner AND m.member = current_user::regrole
      AND m.grantor = m.member)
  END AS puede_delegar_como_propietario
FROM firmas f LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f.firma)
LEFT JOIN pg_roles r ON r.oid = p.proowner ORDER BY f.firma;

SELECT r.rolname AS rol, c.oid::regclass AS relacion,
  has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS permiso_de_tabla,
  ARRAY(SELECT format('%s por %s (%s)', a.privilege_type, a.grantor::regrole,
    CASE WHEN a.is_grantable THEN 'delegable' ELSE 'sin delegación' END)
    FROM aclexplode(c.relacl) a WHERE a.grantee = r.oid ORDER BY a.privilege_type, a.grantor) AS acl_tabla_directa,
  ARRAY(SELECT format('%s %I por %s (%s)', x.privilege_type, a.attname, x.grantor::regrole,
    CASE WHEN x.is_grantable THEN 'delegable' ELSE 'sin delegación' END)
    FROM pg_attribute a, aclexplode(a.attacl) x WHERE a.attrelid = c.oid AND x.grantee = r.oid
    ORDER BY x.privilege_type, a.attname, x.grantor) AS acl_columnas_directa,
  ARRAY(SELECT v.permiso || ' ' || a.attname FROM pg_attribute a
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) v(permiso)
    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege(r.oid, c.oid, a.attnum, v.permiso) ORDER BY v.permiso, a.attname) AS permisos_columnas
FROM pg_roles r CROSS JOIN pg_class c WHERE r.rolname ~* '(cierre|salida|liquidaci)'
  AND c.oid IN (to_regclass('public.jornadas'), to_regclass('public.fichajes'), to_regclass('public.horas_extra_pro'),
    to_regclass('public.usuarios'), to_regclass('public.agenda_eventos'))
ORDER BY r.rolname, c.oid::regclass::text;

SELECT p.polrelid::regclass AS relacion, p.polname, p.polcmd, p.polpermissive, p.polroles,
  pg_get_expr(p.polqual, p.polrelid) AS lectura, pg_get_expr(p.polwithcheck, p.polrelid) AS escritura
FROM pg_policy p WHERE p.polrelid IN (to_regclass('public.jornadas'), to_regclass('public.fichajes'), to_regclass('public.horas_extra_pro'),
    to_regclass('public.usuarios'), to_regclass('public.agenda_eventos'))
  AND (0 = ANY(p.polroles) OR EXISTS (SELECT FROM pg_roles r WHERE r.oid = ANY(p.polroles) AND r.rolname ~* '(cierre|salida|liquidaci)'))
ORDER BY p.polrelid::regclass::text, p.polname;
SELECT r.rolname AS rol, d.dbid, d.classid::regclass AS catalogo, d.objid, d.objsubid, d.deptype,
  CASE WHEN d.dbid = 0 OR d.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
    THEN pg_describe_object(d.classid, d.objid, d.objsubid) END AS dependencia
FROM pg_shdepend d JOIN pg_roles r ON r.oid = d.refobjid
WHERE d.refclassid = 'pg_authid'::regclass AND r.rolname ~* '(cierre|salida|liquidaci)'
ORDER BY r.rolname, d.dbid, d.classid, d.objid, d.objsubid, d.deptype;
ROLLBACK;
