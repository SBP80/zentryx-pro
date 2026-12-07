-- Propuesta pendiente, exclusivamente Supabase Pruebas. Ver procedimiento y preflight.
-- Instala las tablas canónicas vacías si faltan ambas y añade el lector privado en la misma transacción.
-- DDL de catálogo contrastado en la PR #6, comentario 7468516779 (07/12/2026).
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
SET LOCAL createrole_self_grant = '';

DO $guardia$
DECLARE
  tabla regclass;
BEGIN
  IF current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
     OR (SELECT count(*) FROM public.config_empresa) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas')
     OR NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'zx_fichaje_retos_prueba' AND c.relname = 'retos' AND c.relkind = 'r')
     OR to_regprocedure('zx_identidad_privada.contexto_empresa(uuid)') IS NULL
     OR to_regprocedure('zx_rls_privado.estado_avisos_pruebas_v1()') IS NULL THEN
    RAISE EXCEPTION 'ZX entorno o dependencias de Pruebas no verificados';
  END IF;
  IF to_regclass('public.config_control_fichaje') IS NOT NULL
     OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'zx_fichaje_privado' AND p.proname = 'cobertura_apertura_pruebas_v1'
         AND p.pronargs = 1 AND p.proargtypes[0] = 'date'::regtype)
     OR to_regnamespace('zx_fichaje_cobertura_pruebas') IS NOT NULL
     OR to_regrole('zx_fichaje_cobertura_propietario') IS NOT NULL
     OR to_regrole('zx_fichaje_cobertura_lector') IS NOT NULL THEN
    RAISE EXCEPTION 'ZX revisar objeto legado o instalación previa';
  END IF;
  IF (to_regclass('public.control_fichajes_config') IS NULL) <> (to_regclass('public.solicitudes_laborales') IS NULL) THEN
    RAISE EXCEPTION 'ZX instalación parcial de las tablas canónicas';
  END IF;
  IF to_regclass('public.control_fichajes_config') IS NULL THEN
    CREATE TABLE public.control_fichajes_config (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      usuario_id text NOT NULL UNIQUE,
      activo boolean DEFAULT true,
      hora_entrada time DEFAULT '08:00:00',
      hora_salida time DEFAULT '17:00:00',
      margen_entrada_min integer DEFAULT 15,
      margen_salida_min integer DEFAULT 15,
      max_descanso_min integer DEFAULT 30,
      max_comida_min integer DEFAULT 60,
      max_jornada_horas numeric DEFAULT 12,
      avisar_usuario boolean DEFAULT true,
      avisar_admin boolean DEFAULT true,
      crear_incidencias boolean DEFAULT true,
      geolocalizacion_app_abierta boolean DEFAULT false,
      updated_at timestamptz DEFAULT now()
    );
    CREATE INDEX idx_control_fichajes_config_usuario ON public.control_fichajes_config (usuario_id);
    CREATE TABLE public.solicitudes_laborales (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      usuario_id text NOT NULL,
      usuario text,
      nombre text,
      tipo text NOT NULL,
      estado text DEFAULT 'pendiente',
      fecha_inicio date NOT NULL,
      fecha_fin date,
      hora_inicio time,
      hora_fin time,
      total_horas numeric DEFAULT 0,
      total_dias numeric DEFAULT 0,
      motivo text,
      respuesta_admin text,
      aprobado_por text,
      aprobado_at timestamptz,
      justificante_url text,
      justificante_nombre text,
      created_at timestamptz DEFAULT now()
    );
    ALTER TABLE public.control_fichajes_config ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.solicitudes_laborales ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.control_fichajes_config, public.solicitudes_laborales
      FROM PUBLIC, anon, authenticated, service_role;
    IF EXISTS (SELECT FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      WHERE c.oid IN ('public.control_fichajes_config'::regclass, 'public.solicitudes_laborales'::regclass)
        AND a.grantee <> c.relowner) THEN RAISE EXCEPTION 'ZX permisos por defecto en tablas nuevas'; END IF;
  END IF;
  LOCK TABLE public.control_fichajes_config, public.solicitudes_laborales IN SHARE ROW EXCLUSIVE MODE;
  FOREACH tabla IN ARRAY ARRAY['public.control_fichajes_config'::regclass, 'public.solicitudes_laborales'::regclass] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = tabla AND relkind = 'r' AND relrowsecurity)
       OR EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent = tabla OR inhrelid = tabla)
       OR NOT EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid
         WHERE k.conrelid = tabla AND k.contype = 'p' AND k.convalidated AND a.attname = 'id'
           AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull AND a.atttypid = 'uuid'::regtype
           AND k.conkey = ARRAY[a.attnum])
       OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = tabla AND polcmd IN ('r', '*') AND 0 = ANY(polroles)) THEN
      RAISE EXCEPTION 'ZX clave, RLS o política pública incompatible en %', tabla;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid
      WHERE k.conrelid = 'public.control_fichajes_config'::regclass AND k.contype = 'u' AND k.convalidated
        AND a.attname = 'usuario_id' AND a.attnotnull AND k.conkey = ARRAY[a.attnum]) THEN
    RAISE EXCEPTION 'ZX falta la unicidad canónica del control individual';
  END IF;
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.control_fichajes_config', 'usuario_id', 'text'), ('public.control_fichajes_config', 'activo', 'boolean'),
      ('public.control_fichajes_config', 'hora_entrada', 'time'), ('public.control_fichajes_config', 'hora_salida', 'time'),
      ('public.control_fichajes_config', 'margen_entrada_min', 'integer'), ('public.control_fichajes_config', 'margen_salida_min', 'integer'),
      ('public.control_fichajes_config', 'max_descanso_min', 'integer'), ('public.control_fichajes_config', 'max_comida_min', 'integer'),
      ('public.control_fichajes_config', 'max_jornada_horas', 'numeric'), ('public.solicitudes_laborales', 'usuario_id', 'text'),
      ('public.solicitudes_laborales', 'estado', 'text'), ('public.solicitudes_laborales', 'tipo', 'text'),
      ('public.solicitudes_laborales', 'fecha_inicio', 'date'), ('public.solicitudes_laborales', 'fecha_fin', 'date'),
      ('public.solicitudes_laborales', 'hora_inicio', 'time'), ('public.solicitudes_laborales', 'hora_fin', 'time')
    ) AS esperado(relacion, columna, tipo)
    WHERE NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = esperado.relacion::regclass
      AND a.attname = esperado.columna AND a.atttypid = esperado.tipo::regtype AND a.attnum > 0 AND NOT a.attisdropped)
  ) THEN RAISE EXCEPTION 'ZX columnas canónicas incompatibles'; END IF;
END $guardia$;

CREATE ROLE zx_fichaje_cobertura_propietario NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE zx_fichaje_cobertura_lector NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA zx_fichaje_cobertura_pruebas;
REVOKE ALL ON SCHEMA zx_fichaje_cobertura_pruebas FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, CREATE ON SCHEMA zx_fichaje_cobertura_pruebas TO zx_fichaje_cobertura_propietario;
GRANT USAGE ON SCHEMA zx_fichaje_cobertura_pruebas TO zx_fichaje_cobertura_lector;
GRANT USAGE ON SCHEMA public, zx_identidad_privada, zx_rls_privado TO zx_fichaje_cobertura_propietario;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid), zx_rls_privado.estado_avisos_pruebas_v1()
  TO zx_fichaje_cobertura_propietario;
GRANT SELECT (usuario_id, activo, hora_entrada, hora_salida, margen_entrada_min, margen_salida_min,
  max_descanso_min, max_comida_min, max_jornada_horas) ON public.control_fichajes_config TO zx_fichaje_cobertura_propietario;
GRANT SELECT (usuario_id, estado, tipo, fecha_inicio, fecha_fin, hora_inicio, hora_fin)
  ON public.solicitudes_laborales TO zx_fichaje_cobertura_propietario;

CREATE FUNCTION zx_fichaje_cobertura_pruebas.usuario_autorizado()
RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $identidad$
DECLARE
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  usuario text;
BEGIN
  IF current_user <> 'zx_fichaje_cobertura_propietario'
     OR claims->>'role' IS DISTINCT FROM 'authenticated'
     OR claims->'is_anonymous' IS DISTINCT FROM 'false'::jsonb
     OR NOT coalesce((claims->>'session_id') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$', false)
     OR NOT coalesce((claims->>'sub') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$', false) THEN
    RAISE EXCEPTION 'Sesión o alcance no autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT x.usuario_id::text INTO STRICT usuario
    FROM zx_identidad_privada.contexto_empresa((claims->>'session_id')::uuid) x
    WHERE x.empresa_id = 'allcalor-pruebas' AND x.usuario_id IS NOT NULL
      AND lower(btrim(x.rol)) IN ('desarrollador', 'developer', 'dev')
      AND x.modulos->'inicio' = 'true'::jsonb AND x.modulos->'fichaje' = 'true'::jsonb
      AND x.modulos->'horas_extra' = 'true'::jsonb;
  RETURN usuario;
EXCEPTION WHEN no_data_found OR too_many_rows THEN
  RAISE EXCEPTION 'Sesión o alcance no autorizado' USING ERRCODE = '42501';
END $identidad$;

CREATE POLICY zx_cobertura_cuenta_propia ON public.control_fichajes_config
  FOR SELECT TO zx_fichaje_cobertura_propietario USING (usuario_id = zx_fichaje_cobertura_pruebas.usuario_autorizado());
CREATE POLICY zx_cobertura_cuenta_propia ON public.solicitudes_laborales
  FOR SELECT TO zx_fichaje_cobertura_propietario USING (usuario_id = zx_fichaje_cobertura_pruebas.usuario_autorizado());

CREATE FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog SET row_security = on AS $lector$
DECLARE
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  usuario_verificado text;
  tabla regclass;
  rol oid := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  controles jsonb;
  solicitudes record;
  calendario jsonb;
BEGIN
  usuario_verificado := zx_fichaje_cobertura_pruebas.usuario_autorizado();
  IF current_setting('transaction_isolation') <> 'serializable' OR p_fecha IS NULL OR NOT isfinite(p_fecha) THEN
    RETURN NULL;
  END IF;
  -- Comprueba que ninguna política adicional o sustituida pueda ocultar filas de la cuenta.
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = rol) THEN RETURN NULL; END IF;
  FOREACH tabla IN ARRAY ARRAY['public.control_fichajes_config'::regclass, 'public.solicitudes_laborales'::regclass] LOOP
    IF NOT row_security_active(tabla) OR (SELECT count(*) FROM pg_policy WHERE polrelid = tabla
        AND polcmd IN ('r', '*') AND polroles && ARRAY[0::oid, rol]) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = tabla AND polcmd = 'r' AND polpermissive
         AND polroles = ARRAY[rol] AND polname = 'zx_cobertura_cuenta_propia'
         AND pg_get_expr(polqual, polrelid) = '(usuario_id = zx_fichaje_cobertura_pruebas.usuario_autorizado())') THEN
      RETURN NULL;
    END IF;
  END LOOP;

  SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) INTO controles FROM (
    SELECT usuario_id, hora_entrada, hora_salida, margen_entrada_min AS margen_entrada,
      margen_salida_min AS margen_salida, max_descanso_min AS descanso_max,
      max_comida_min AS comida_max, max_jornada_horas AS jornada_max_horas
    FROM public.control_fichajes_config
    WHERE usuario_id = usuario_verificado AND activo IS TRUE
    LIMIT 2
  ) c;

  -- Una ausencia aprobada en cualquier tramo del día bloquea el piloto de apertura.
  -- Fechas inclusivas, incluidas solicitudes de varios días. Los datos dudosos tampoco
  -- se convierten en ausencia de solicitudes. Solo se devuelven indicadores agregados.
  SELECT count(*) = 0 AS sin_solicitudes_aplicables, NOT coalesce(bool_or(
    s.estado IS DISTINCT FROM 'aprobada' OR s.tipo NOT IN ('asuntos_propios', 'vacaciones',
      'permiso_retribuido', 'permiso_sin_sueldo', 'baja_medica', 'otros') OR s.tipo IS NULL
    OR s.fecha_inicio IS NULL OR s.fecha_fin IS NULL OR NOT isfinite(s.fecha_inicio) OR NOT isfinite(s.fecha_fin)
    OR s.fecha_fin < s.fecha_inicio OR (s.hora_inicio IS NULL) <> (s.hora_fin IS NULL)
    OR s.hora_inicio = time '24:00' OR s.hora_fin = time '24:00'
    OR (s.fecha_inicio = s.fecha_fin AND s.hora_inicio >= s.hora_fin)
    OR (s.tipo = 'asuntos_propios' AND s.hora_inicio IS NULL)
  ), false) AS intervalos_verificados INTO solicitudes
    FROM public.solicitudes_laborales s
    WHERE s.usuario_id = usuario_verificado
      AND s.estado IS DISTINCT FROM 'pendiente' AND s.estado IS DISTINCT FROM 'rechazada'
      AND (p_fecha BETWEEN s.fecha_inicio AND s.fecha_fin OR s.fecha_inicio IS NULL OR s.fecha_fin IS NULL
        OR NOT isfinite(s.fecha_inicio) OR NOT isfinite(s.fecha_fin) OR s.fecha_fin < s.fecha_inicio);

  calendario := zx_rls_privado.estado_avisos_pruebas_v1();
  RETURN jsonb_build_object('usuario_id', usuario_verificado, 'empresa_id', 'allcalor-pruebas',
    'propietario', (claims->>'sub')::uuid, 'sesion_id', (claims->>'session_id')::uuid, 'fecha', p_fecha, 'controles', controles,
    'sin_solicitudes_aplicables', solicitudes.sin_solicitudes_aplicables, 'intervalos_verificados', solicitudes.intervalos_verificados,
    'calendario_completo', coalesce(calendario->'calendario_completo_verificado' = 'true'::jsonb
      AND calendario->'calendario_oficial'->'verificado' = 'true'::jsonb
      AND calendario->>'fecha' = p_fecha::text, false),
    'festivo', calendario->'calendario_oficial'->'festivo_hoy');
END $lector$;

REVOKE ALL ON FUNCTION zx_fichaje_cobertura_pruebas.usuario_autorizado(),
  zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) TO zx_fichaje_cobertura_lector;
GRANT zx_fichaje_cobertura_propietario TO CURRENT_USER WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
ALTER FUNCTION zx_fichaje_cobertura_pruebas.usuario_autorizado() OWNER TO zx_fichaje_cobertura_propietario;
ALTER FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) OWNER TO zx_fichaje_cobertura_propietario;
REVOKE CREATE ON SCHEMA zx_fichaje_cobertura_pruebas FROM zx_fichaje_cobertura_propietario;
REVOKE zx_fichaje_cobertura_propietario FROM CURRENT_USER GRANTED BY CURRENT_USER;

DO $permisos$
DECLARE
  propietario oid := 'zx_fichaje_cobertura_propietario'::regrole;
  lector oid := 'zx_fichaje_cobertura_lector'::regrole;
  pasarela oid := 'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid = pasarela AND proowner = propietario AND prosecdef)
     OR NOT has_function_privilege(lector, pasarela, 'EXECUTE')
     OR NOT has_schema_privilege(lector, 'zx_fichaje_cobertura_pruebas', 'USAGE')
     OR NOT has_schema_privilege(propietario, 'zx_identidad_privada', 'USAGE')
     OR NOT has_schema_privilege(propietario, 'zx_rls_privado', 'USAGE')
     OR NOT has_function_privilege(propietario, 'zx_identidad_privada.contexto_empresa(uuid)', 'EXECUTE')
     OR NOT has_function_privilege(propietario, 'zx_rls_privado.estado_avisos_pruebas_v1()', 'EXECUTE')
     OR EXISTS (SELECT FROM pg_roles WHERE oid IN (propietario, lector)
       AND (rolcanlogin OR rolsuper OR rolinherit OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
     OR EXISTS (SELECT FROM pg_auth_members WHERE member IN (propietario, lector)
       OR (roleid IN (propietario, lector) AND (inherit_option OR set_option)))
     OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
       AND (has_schema_privilege(lector, n.oid, 'CREATE') OR has_schema_privilege(propietario, n.oid, 'CREATE')))
     OR EXISTS (SELECT FROM pg_database d WHERE d.datname = current_database()
       AND (has_database_privilege(lector, d.oid, 'CREATE') OR has_database_privilege(propietario, d.oid, 'CREATE')))
     OR EXISTS (SELECT FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid IN (pasarela, 'zx_fichaje_cobertura_pruebas.usuario_autorizado()'::regprocedure)
         AND a.grantee <> propietario AND (p.oid <> pasarela OR a.grantee <> lector OR a.is_grantable))
     OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'zx_fichaje_apertura_prueba')
       AND has_function_privilege(r.oid, pasarela, 'EXECUTE')) THEN
    RAISE EXCEPTION 'ZX permisos de cobertura inesperados';
  END IF;
  IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname LIKE 'zx!_%' ESCAPE '!' AND ((has_schema_privilege(lector, n.oid, 'USAGE')
      AND has_function_privilege(lector, p.oid, 'EXECUTE') AND p.oid <> pasarela)
      OR (has_schema_privilege(propietario, n.oid, 'USAGE') AND has_function_privilege(propietario, p.oid, 'EXECUTE')
        AND p.oid NOT IN (pasarela, 'zx_fichaje_cobertura_pruebas.usuario_autorizado()'::regprocedure,
          'zx_identidad_privada.contexto_empresa(uuid)'::regprocedure, 'zx_rls_privado.estado_avisos_pruebas_v1()'::regprocedure)))) THEN
    RAISE EXCEPTION 'ZX acceso efectivo a otras funciones privadas';
  END IF;
  IF EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND ((has_schema_privilege(lector, n.oid, 'USAGE')
          AND (has_table_privilege(lector, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(lector, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
        OR (has_schema_privilege(propietario, n.oid, 'USAGE')
          AND (has_table_privilege(propietario, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(propietario, c.oid, 'INSERT,UPDATE,REFERENCES')
            OR (c.oid NOT IN ('public.control_fichajes_config'::regclass, 'public.solicitudes_laborales'::regclass)
              AND has_any_column_privilege(propietario, c.oid, 'SELECT')))))) THEN
    RAISE EXCEPTION 'ZX acceso directo o privilegios generales de datos';
  END IF;
END $permisos$;

COMMIT;
