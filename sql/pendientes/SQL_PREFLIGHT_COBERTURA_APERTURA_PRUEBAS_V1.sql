-- Inventario de solo lectura. Revisar la conexión antes de ejecutarlo tras autorización.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

-- La declaración del cliente se contrasta con el destino TLS y los marcadores de base.
SELECT current_database() AS base, current_user AS operador, current_setting('server_version') AS postgres,
  current_setting('transaction_read_only') AS solo_lectura,
  current_setting('zx_fichaje.proyecto_pruebas', true) IS NOT DISTINCT FROM 'vgjojudvojnhmnmmlhnz' AS declaracion_pruebas,
  EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'zx_fichaje_retos_prueba' AND c.relname = 'retos' AND c.relkind = 'r') AS retos_pruebas,
  to_regclass('public.config_control_fichaje') IS NOT NULL AS nombre_legado,
  EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'zx_fichaje_privado' AND p.proname = 'cobertura_apertura_pruebas_v1'
         AND p.pronargs = 1 AND p.proargtypes[0] = 'date'::regtype) AS pasarela_legada,
  to_regnamespace('zx_fichaje_cobertura_pruebas') IS NOT NULL AS esquema_cobertura;
SELECT count(*) = 1 AND count(*) FILTER (WHERE empresa_id = 'allcalor-pruebas') = 1 AS empresa_exclusiva_pruebas
  FROM public.config_empresa;

WITH esperados(nombre) AS (VALUES (current_user::text), ('anon'), ('authenticated'), ('service_role'),
  ('zx_fichaje_apertura_prueba'), ('zx_fichaje_cobertura_propietario'), ('zx_fichaje_cobertura_lector'))
SELECT DISTINCT e.nombre, r.oid IS NOT NULL AS existe, r.rolcanlogin AS login,
  r.rolsuper AS superusuario, r.rolbypassrls AS bypassrls, r.rolinherit AS hereda,
  r.rolcreaterole AS crea_roles, r.rolcreatedb AS crea_bases, r.rolreplication AS replica
  FROM esperados e LEFT JOIN pg_roles r ON r.rolname = e.nombre ORDER BY 1;
SELECT roleid::regrole AS rol, member::regrole AS miembro, grantor::regrole AS concedente,
  admin_option AS admin, inherit_option AS hereda, set_option AS puede_asumir
  FROM pg_auth_members WHERE roleid::regrole::text LIKE 'zx!_fichaje%' ESCAPE '!'
    OR member::regrole::text LIKE 'zx!_fichaje%' ESCAPE '!' OR member::regrole::text = current_user ORDER BY 1, 2;

WITH esperadas(nombre) AS (VALUES ('public.config_empresa'), ('public.horarios_usuario'), ('public.festivos'),
  ('public.usuarios'), ('public.jornadas'), ('public.fichajes'), ('public.control_fichajes_config'),
  ('public.solicitudes_laborales'), ('zx_fichaje_privado.condiciones_importacion'), ('auth.sessions'))
SELECT e.nombre AS relacion, c.oid IS NOT NULL AS existe, c.relowner::regrole AS propietario,
  c.relkind AS clase, c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forzada,
  has_table_privilege(current_user, c.oid, 'SELECT') AS operador_select, c.relacl AS acl
  FROM esperadas e LEFT JOIN pg_namespace n ON n.nspname = split_part(e.nombre, '.', 1)
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = split_part(e.nombre, '.', 2) ORDER BY 1;

-- Contrastar estos metadatos con el DDL autorizado, sin leer filas de las tablas canónicas.
SELECT a.attrelid::regclass AS tabla, a.attnum AS posicion, a.attname AS columna,
  format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS no_nulo, a.attidentity AS identidad,
  a.attgenerated AS generada, pg_get_expr(d.adbin, d.adrelid) AS valor_por_defecto, a.attacl AS acl
  FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid IN (to_regclass('public.control_fichajes_config'), to_regclass('public.solicitudes_laborales'))
    AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1, 2;
SELECT conrelid::regclass AS tabla, conname, convalidated, pg_get_constraintdef(oid) AS definicion
  FROM pg_constraint WHERE conrelid IN (to_regclass('public.control_fichajes_config'), to_regclass('public.solicitudes_laborales')) ORDER BY 1, 2;
SELECT indrelid::regclass AS tabla, indisvalid AS valido, pg_get_indexdef(indexrelid) AS definicion
  FROM pg_index WHERE indrelid IN (to_regclass('public.control_fichajes_config'), to_regclass('public.solicitudes_laborales')) ORDER BY 1, 3;
SELECT polrelid::regclass AS tabla, polname, polpermissive, polcmd, polroles,
  pg_get_expr(polqual, polrelid) AS lectura, pg_get_expr(polwithcheck, polrelid) AS escritura
  FROM pg_policy WHERE polrelid IN (to_regclass('public.control_fichajes_config'), to_regclass('public.solicitudes_laborales')) ORDER BY 1, 2;
SELECT tgrelid::regclass AS tabla, tgenabled AS activo, pg_get_triggerdef(oid) AS definicion
  FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (to_regclass('public.control_fichajes_config'), to_regclass('public.solicitudes_laborales')) ORDER BY 1, 3;

WITH esperadas(firma) AS (VALUES ('zx_identidad_privada.contexto_empresa(uuid)'), ('auth.jwt()'), ('auth.uid()'),
  ('zx_rls_privado.estado_avisos_pruebas_v1()'), ('zx_rls_privado.parte_semanal_propio_v2(date)'),
  ('zx_rls_privado.extras_semana_propia_v2(date)'), ('zx_rls_privado.historial_movimientos_pruebas_v1()'),
  ('zx_fichaje_cobertura_pruebas.usuario_autorizado()'), ('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'))
SELECT e.firma, p.oid IS NOT NULL AS existe, p.proowner::regrole AS propietario, p.prosecdef AS definer,
  p.proconfig AS configuracion, md5(pg_get_functiondef(p.oid)) AS huella_definicion, p.proacl AS acl,
  has_schema_privilege(current_user, p.pronamespace, 'USAGE') AS operador_uso_esquema,
  has_function_privilege(current_user, p.oid, 'EXECUTE WITH GRANT OPTION') AS operador_puede_delegar
  FROM esperadas e LEFT JOIN pg_namespace n ON n.nspname = split_part(e.firma, '.', 1)
  LEFT JOIN pg_proc p ON p.pronamespace = n.oid AND p.proname = split_part(split_part(e.firma, '.', 2), '(', 1)
    AND oidvectortypes(p.proargtypes) = rtrim(split_part(e.firma, '(', 2), ')') ORDER BY 1;

-- Acceso efectivo, incluidos PUBLIC, privilegios por columna y membresías.
SELECT r.rolname AS rol, c.oid::regclass AS relacion, has_schema_privilege(r.oid, c.relnamespace, 'USAGE') AS usa_esquema,
  has_table_privilege(r.oid, c.oid, 'SELECT') AS tabla_select,
  has_any_column_privilege(r.oid, c.oid, 'SELECT') AS alguna_columna_select,
  (has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')) AS modifica
  FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE r.rolname IN (current_user, 'anon', 'authenticated', 'service_role', 'zx_fichaje_apertura_prueba',
    'zx_fichaje_cobertura_propietario', 'zx_fichaje_cobertura_lector')
  AND (n.nspname || '.' || c.relname) IN ('public.control_fichajes_config', 'public.solicitudes_laborales',
    'public.horarios_usuario', 'public.festivos', 'public.jornadas', 'public.fichajes', 'auth.sessions') ORDER BY 1, 2;
SELECT r.rolname AS rol, p.oid::regprocedure AS funcion,
  has_schema_privilege(r.oid, n.oid, 'USAGE') AND has_function_privilege(r.oid, p.oid, 'EXECUTE') AS ejecutable
  FROM pg_roles r CROSS JOIN pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE r.rolname IN (current_user, 'anon', 'authenticated', 'service_role', 'zx_fichaje_apertura_prueba',
    'zx_fichaje_cobertura_propietario', 'zx_fichaje_cobertura_lector')
  AND (n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')') IN (
    'zx_identidad_privada.contexto_empresa(uuid)', 'zx_rls_privado.estado_avisos_pruebas_v1()',
    'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)') ORDER BY 1, 2;
ROLLBACK;
