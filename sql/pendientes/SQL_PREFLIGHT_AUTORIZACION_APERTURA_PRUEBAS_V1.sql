-- Solo lectura. Antes de revisar la instalación y de nuevo después de instalar en Pruebas.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;

SELECT current_user AS operador, session_user AS operador_sesion, current_setting('server_version_num') AS version,
  to_regclass('zx_fichaje_retos_prueba.retos') IS NOT NULL AS marcador_pruebas,
  NOT row_security_active('public.config_empresa') AND count(*) = 1
    AND bool_and(empresa_id = 'allcalor-pruebas') IS TRUE AS empresa_pruebas,
  to_regnamespace('zx_fichaje_apertura_privada') IS NOT NULL AS esquema_apertura,
  (SELECT rolcreaterole OR rolsuper FROM pg_roles WHERE rolname = current_user) AS puede_crear_roles,
  has_database_privilege(current_database(), 'CREATE') AS puede_crear_esquema
FROM public.config_empresa;

WITH esperadas(nombre) AS (VALUES ('public.config_empresa'), ('public.horarios_usuario'), ('public.festivos'),
  ('public.usuarios'), ('public.jornadas'), ('public.fichajes'))
SELECT e.nombre, c.relowner::regrole AS propietario, pg_has_role(c.relowner, 'USAGE') AS puede_gestionar_politicas,
  c.relkind, c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forzada,
  EXISTS (SELECT FROM pg_inherits WHERE inhparent = c.oid OR inhrelid = c.oid) AS herencia,
  EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid AND NOT p.polpermissive
    AND 0 = ANY(p.polroles)) AS restrictiva_publica,
  CASE WHEN e.nombre IN ('public.jornadas', 'public.fichajes') AND c.oid IS NOT NULL
    THEN pg_get_serial_sequence(e.nombre, 'id') END AS secuencia,
  EXISTS (SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE i.indrelid = c.oid AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate
      AND i.indnkeyatts = 1 AND i.indpred IS NULL AND a.attname = 'operacion_id' AND a.atttypid = 'uuid'::regtype
  ) AS uuid_unico
FROM esperadas e LEFT JOIN pg_class c ON c.oid = to_regclass(e.nombre) ORDER BY e.nombre;

WITH firmas(firma, definer_esperado) AS (VALUES ('zx_identidad_privada.contexto_empresa(uuid)', true),
  ('public.zx_historial_movimientos_pruebas_v1()', false), ('zx_rls_privado.historial_movimientos_pruebas_v1()', true),
  ('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)', true))
SELECT f.*, p.proowner::regrole AS propietario, p.prosecdef AS definer,
  has_schema_privilege(p.pronamespace, 'USAGE WITH GRANT OPTION') AS puede_conceder_uso,
  has_function_privilege(p.oid, 'EXECUTE WITH GRANT OPTION') AS puede_conceder_exec,
  CASE WHEN f.firma = 'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)' THEN
    pg_has_role(session_user, current_user::regrole, 'SET') AND prop.rolname = 'zx_fichaje_cobertura_propietario'
    AND p.proacl IS NOT NULL AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) WHERE grantee = 0)
    AND NOT (prop.rolcanlogin OR prop.rolsuper OR prop.rolbypassrls OR prop.rolcreaterole OR prop.rolcreatedb OR prop.rolreplication)
    AND NOT pg_has_role(p.proowner, 'SET,USAGE')
    AND EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = p.proowner AND m.member = current_user::regrole
      AND m.grantor <> m.member AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)
    AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = p.proowner AND m.member = current_user::regrole
      AND m.grantor = m.member)
  END AS puede_delegar_como_propietario,
  CASE WHEN f.firma = 'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)' THEN
    ARRAY(SELECT format('%I: ADMIN=%s SET=%s INHERIT=%s', m.grantor::regrole::text, m.admin_option,
      m.set_option, m.inherit_option) FROM pg_auth_members m WHERE m.roleid = p.proowner AND m.member = current_user::regrole
      ORDER BY m.oid)
  END AS membresias_operador
FROM firmas f LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f.firma)
LEFT JOIN pg_roles prop ON prop.oid = p.proowner ORDER BY f.firma;

SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb, rolreplication,
  ARRAY(SELECT m.roleid::regrole::text FROM pg_auth_members m WHERE m.member = r.oid) AS roles_adquiridos,
  ARRAY(SELECT m.member::regrole::text FROM pg_auth_members m WHERE m.roleid = r.oid
    AND (m.set_option OR m.inherit_option)) AS acceso_efectivo
FROM pg_roles r WHERE rolname IN ('zx_fichaje_apertura_prueba', 'zx_fichaje_cotejo_apertura_prueba',
  'zx_fichaje_transporte_prueba', 'zx_fichaje_cierre_prueba') ORDER BY rolname;

WITH roles AS (SELECT oid, rolname FROM pg_roles WHERE rolname IN
  ('zx_fichaje_apertura_prueba','zx_fichaje_cotejo_apertura_prueba','zx_fichaje_transporte_prueba',
   'zx_fichaje_cierre_prueba','zx_fichaje_cobertura_lector','anon','authenticated','service_role'))
SELECT r.rolname, p.oid::regprocedure AS firma, p.proowner::regrole AS propietario, p.prosecdef AS definer,
  has_schema_privilege(r.oid, p.pronamespace, 'USAGE') AND has_function_privilege(r.oid, p.oid, 'EXECUTE') AS ejecutable
FROM roles r CROSS JOIN pg_proc p WHERE p.oid IN (
  to_regprocedure('zx_identidad_privada.contexto_empresa(uuid)'),
  to_regprocedure('public.zx_historial_movimientos_pruebas_v1()'),
  to_regprocedure('zx_rls_privado.historial_movimientos_pruebas_v1()'),
  to_regprocedure('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'),
  to_regprocedure('zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'))
ORDER BY r.rolname, p.oid::regprocedure::text;

SELECT p.polrelid::regclass AS relacion, p.polname, p.polcmd, p.polpermissive,
  pg_get_expr(p.polqual, p.polrelid) AS lectura, pg_get_expr(p.polwithcheck, p.polrelid) AS escritura
FROM pg_policy p WHERE p.polroles && array_remove(ARRAY[
  to_regrole('zx_fichaje_apertura_prueba')::oid, to_regrole('zx_fichaje_cotejo_apertura_prueba')::oid], NULL)
ORDER BY p.polrelid::regclass::text, p.polname;
ROLLBACK;
