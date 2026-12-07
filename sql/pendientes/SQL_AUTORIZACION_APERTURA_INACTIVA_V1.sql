-- Propuesta pendiente. Solo Supabase Zentryx PRO Pruebas. Ver procedimiento antes de ejecutar.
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
     OR to_regclass('zx_fichaje_retos_prueba.retos') IS NULL
     OR row_security_active('public.config_empresa')
     OR (SELECT count(*) FROM public.config_empresa) <> 1
     OR NOT EXISTS (SELECT FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas') THEN
    RAISE EXCEPTION 'ZX destino exclusivo de Pruebas no acreditado';
  END IF;
  IF to_regrole('zx_fichaje_apertura_prueba') IS NOT NULL
     OR to_regrole('zx_fichaje_cotejo_apertura_prueba') IS NOT NULL
     OR to_regnamespace('zx_fichaje_apertura_privada') IS NOT NULL THEN
    RAISE EXCEPTION 'ZX objetos de apertura ya presentes';
  END IF;
  IF EXISTS (
    SELECT FROM (VALUES
      ('zx_identidad_privada.contexto_empresa(uuid)', true),
      ('public.zx_historial_movimientos_pruebas_v1()', false),
      ('zx_rls_privado.historial_movimientos_pruebas_v1()', true),
      ('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)', true)
    ) AS esperado(firma, definer)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(esperado.firma)
    WHERE p.prosecdef IS DISTINCT FROM esperado.definer
  ) THEN RAISE EXCEPTION 'ZX funciones instaladas incompatibles'; END IF;

  LOCK TABLE public.config_empresa, public.horarios_usuario, public.festivos, public.usuarios,
    public.jornadas, public.fichajes IN SHARE ROW EXCLUSIVE MODE;
  FOREACH tabla IN ARRAY ARRAY['public.config_empresa'::regclass, 'public.horarios_usuario'::regclass,
    'public.festivos'::regclass, 'public.usuarios'::regclass, 'public.jornadas'::regclass, 'public.fichajes'::regclass] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid = tabla AND relkind = 'r' AND relrowsecurity)
       OR EXISTS (SELECT FROM pg_inherits WHERE inhparent = tabla OR inhrelid = tabla)
       OR EXISTS (SELECT FROM pg_policy WHERE polrelid = tabla AND NOT polpermissive
          AND 0 = ANY(polroles)) THEN
      RAISE EXCEPTION 'ZX RLS, herencia o política restrictiva pública incompatibles en %', tabla;
    END IF;
  END LOOP;
  FOREACH tabla IN ARRAY ARRAY['public.jornadas'::regclass, 'public.fichajes'::regclass] LOOP
    IF pg_get_serial_sequence(tabla::text, 'id') IS NULL OR NOT EXISTS (
      SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
      WHERE i.indrelid = tabla AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate
        AND i.indnkeyatts = 1 AND i.indpred IS NULL AND a.attname = 'operacion_id' AND a.atttypid = 'uuid'::regtype
    ) THEN RAISE EXCEPTION 'ZX falta secuencia o unicidad inmediata de operacion_id en %', tabla; END IF;
  END LOOP;
END $guardia$;

CREATE ROLE zx_fichaje_apertura_prueba NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE zx_fichaje_cotejo_apertura_prueba NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA zx_fichaje_apertura_privada;
REVOKE ALL ON SCHEMA zx_fichaje_apertura_privada FROM PUBLIC;
GRANT USAGE ON SCHEMA zx_fichaje_apertura_privada, public, zx_identidad_privada
  TO zx_fichaje_apertura_prueba, zx_fichaje_cotejo_apertura_prueba;
GRANT USAGE ON SCHEMA zx_rls_privado, zx_fichaje_cobertura_pruebas TO zx_fichaje_apertura_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid)
  TO zx_fichaje_apertura_prueba, zx_fichaje_cotejo_apertura_prueba;
GRANT EXECUTE ON FUNCTION public.zx_historial_movimientos_pruebas_v1(),
  zx_rls_privado.historial_movimientos_pruebas_v1() TO zx_fichaje_apertura_prueba;

-- El ADMIN original permite crear una segunda membresía, identificada por su otorgante.
DO $delegar_cobertura$
DECLARE
  operador regrole := current_user::regrole;
  propietario oid := 'zx_fichaje_cobertura_propietario'::regrole;
  funcion regprocedure := 'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'::regprocedure;
  membresias pg_auth_members[];
  acl_original aclitem[];
  acl_esperada aclitem[];
BEGIN
  IF NOT pg_has_role(session_user, operador, 'SET') OR pg_has_role(propietario, 'SET,USAGE')
     OR NOT EXISTS (SELECT FROM pg_auth_members
       WHERE roleid = propietario AND member = operador AND grantor <> operador
         AND admin_option AND NOT set_option AND NOT inherit_option)
     OR EXISTS (SELECT FROM pg_auth_members WHERE roleid = propietario AND member = operador AND grantor = operador)
     OR NOT EXISTS (SELECT FROM pg_roles WHERE oid = propietario AND NOT
       (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
    RAISE EXCEPTION 'ZX delegación administrativa de cobertura no acreditada';
  END IF;

  membresias := ARRAY(SELECT m FROM pg_auth_members m WHERE m.roleid = propietario ORDER BY m.oid);
  SELECT p.proacl INTO acl_original FROM pg_proc p WHERE p.oid = funcion AND p.proowner = propietario;
  IF acl_original IS NULL OR EXISTS (SELECT FROM aclexplode(acl_original) WHERE grantee = 0) THEN
    RAISE EXCEPTION 'ZX propietario o permisos de cobertura incompatibles';
  END IF;
  acl_esperada := acl_original || makeaclitem('zx_fichaje_apertura_prueba'::regrole, propietario, 'EXECUTE', false);

  GRANT zx_fichaje_cobertura_propietario TO CURRENT_USER
    WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY CURRENT_USER;
  SET LOCAL ROLE zx_fichaje_cobertura_propietario;
  GRANT EXECUTE ON FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)
    TO zx_fichaje_apertura_prueba;
  EXECUTE format('SET LOCAL ROLE %s', operador);
  REVOKE zx_fichaje_cobertura_propietario FROM CURRENT_USER GRANTED BY CURRENT_USER;

  IF membresias IS DISTINCT FROM ARRAY(SELECT m FROM pg_auth_members m WHERE m.roleid = propietario ORDER BY m.oid)
     OR pg_has_role(propietario, 'SET,USAGE')
     OR NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = funcion AND p.proowner = propietario
       AND p.proacl @> acl_esperada AND p.proacl <@ acl_esperada
       AND cardinality(p.proacl) = cardinality(acl_esperada)) THEN
    RAISE EXCEPTION 'ZX restauración de membresías o permisos de cobertura no acreditada';
  END IF;
END $delegar_cobertura$;

-- Revalida el JWT y la sesión dentro de las políticas usando el autorizador instalado.
CREATE FUNCTION zx_fichaje_apertura_privada.cuenta() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
DECLARE
  jwt jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  sesion text := jwt->>'session_id';
  cuenta uuid;
BEGIN
  IF jwt->>'role' IS DISTINCT FROM 'authenticated' OR jwt->'is_anonymous' IS DISTINCT FROM 'false'::jsonb
     OR coalesce(jwt->>'sub', '') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
     OR coalesce(sesion, '') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
    RETURN NULL;
  END IF;
  SELECT CASE WHEN count(*) = 1 THEN min(x.usuario_id::text)::uuid END INTO cuenta
  FROM zx_identidad_privada.contexto_empresa(sesion::uuid) x
  WHERE x.empresa_id = 'allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
    AND x.modulos @> '{"inicio":true,"fichaje":true,"horas_extra":true}'::jsonb;
  RETURN cuenta;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION zx_fichaje_apertura_privada.cuenta() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_apertura_privada.cuenta() TO zx_fichaje_apertura_prueba, zx_fichaje_cotejo_apertura_prueba;

GRANT SELECT (empresa_id, laboral) ON public.config_empresa TO zx_fichaje_apertura_prueba;
GRANT SELECT (usuario_id, activo, anio, laboral_meta) ON public.horarios_usuario TO zx_fichaje_apertura_prueba;
GRANT SELECT (empresa_id, fecha, pais, comunidad, provincia, localidad, ambito, tipo, origen, computa_extra)
  ON public.festivos TO zx_fichaje_apertura_prueba;
GRANT SELECT (id, empresa_id, activo, estado, usuario, nombre) ON public.usuarios TO zx_fichaje_apertura_prueba;
GRANT SELECT (id, usuario_id, empresa_id, fecha, estado, operacion_id, entrada, salida, es_festivo,
  tipo_ausencia, minutos_justificados, segundos_objetivo, segundos_trabajados, config_origen,
  config_dia_semana, config_minutos_dia, config_horas_semana, config_hora_entrada, config_hora_salida,
  config_margen_entrada, config_margen_salida, config_descanso_max, config_comida_max, config_jornada_max_horas,
  config_es_dia_laborable, config_vacaciones_anuales, config_asuntos_propios_horas, config_precio_extra,
  config_precio_extra_nocturna, config_precio_extra_festiva, config_pais, config_comunidad, config_provincia,
  config_localidad, config_convenio) ON public.jornadas TO zx_fichaje_apertura_prueba;
GRANT SELECT (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
  ON public.fichajes TO zx_fichaje_apertura_prueba;
GRANT INSERT (usuario_id, empresa_id, operacion_id, estado, fecha, entrada, salida, created_at,
  es_festivo, tipo_festivo, tipo_ausencia, solicitud_id, minutos_justificados, segundos_objetivo,
  segundos_faltantes, minutos_objetivo, minutos_faltantes, segundos_trabajados, segundos_descanso,
  segundos_comida, segundos_extra, minutos_trabajados, minutos_descanso, minutos_comida, minutos_extra, horas_extra,
  config_dia_semana, config_minutos_dia, config_horas_semana, config_hora_entrada, config_hora_salida,
  config_margen_entrada, config_margen_salida, config_descanso_max, config_comida_max, config_jornada_max_horas,
  config_es_dia_laborable, config_vacaciones_anuales, config_asuntos_propios_horas, config_precio_extra,
  config_precio_extra_nocturna, config_precio_extra_festiva, config_pais, config_comunidad, config_provincia,
  config_localidad, config_convenio, config_origen, config_copiada_en, usuario, nombre)
  ON public.jornadas TO zx_fichaje_apertura_prueba;
GRANT INSERT (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id, usuario, nombre)
  ON public.fichajes TO zx_fichaje_apertura_prueba;
GRANT SELECT (empresa_id, operacion_id) ON public.jornadas, public.fichajes TO zx_fichaje_cotejo_apertura_prueba;

DO $grants$
DECLARE
  tabla regclass;
  campo text;
BEGIN
  FOR campo IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.horarios_usuario'::regclass AND attnum > 0 AND NOT attisdropped AND attname IN
    ('empresa_id','entrada','hora_entrada','salida','hora_salida','descanso_min','minutos_descanso',
      'precio_extra','precio_extra_nocturna','precio_extra_festiva')
  LOOP
    EXECUTE format('GRANT SELECT (%I) ON public.horarios_usuario TO zx_fichaje_apertura_prueba', campo);
  END LOOP;
  FOREACH tabla IN ARRAY ARRAY['public.jornadas'::regclass, 'public.fichajes'::regclass] LOOP
    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO zx_fichaje_apertura_prueba', pg_get_serial_sequence(tabla::text, 'id')::regclass);
  END LOOP;
END $grants$;

-- La política restrictiva también contiene políticas permisivas preexistentes dirigidas a PUBLIC.
DO $politicas$
DECLARE
  regla record;
  sujeto text := '(SELECT zx_fichaje_apertura_privada.cuenta())';
  horario text := 'activo IS TRUE AND usuario_id::text = (SELECT zx_fichaje_apertura_privada.cuenta())::text';
BEGIN
  IF EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.horarios_usuario'::regclass
    AND attname = 'empresa_id' AND attnum > 0 AND NOT attisdropped) THEN
    horario := horario || ' AND (empresa_id = ''allcalor-pruebas'' OR empresa_id IS NULL)';
  END IF;
  FOR regla IN SELECT * FROM (VALUES
    ('public.config_empresa', sujeto || ' IS NOT NULL AND empresa_id = ''allcalor-pruebas'''),
    ('public.horarios_usuario', horario),
    ('public.festivos', sujeto || ' IS NOT NULL AND (empresa_id = ''allcalor-pruebas'' OR empresa_id IS NULL OR empresa_id = '''')'),
    ('public.usuarios', 'id::text = ' || sujeto || '::text AND empresa_id = ''allcalor-pruebas'' AND activo AND lower(estado) = ''activo'''),
    ('public.jornadas', 'usuario_id::text = ' || sujeto || '::text AND empresa_id = ''allcalor-pruebas'''),
    ('public.fichajes', 'usuario_id::text = ' || sujeto || '::text AND empresa_id = ''allcalor-pruebas''')
  ) AS r(tabla, condicion) LOOP
    EXECUTE format('CREATE POLICY zx_apertura_lectura ON %s FOR SELECT TO zx_fichaje_apertura_prueba USING (true)', regla.tabla);
    EXECUTE format('CREATE POLICY zx_apertura_limite ON %s AS RESTRICTIVE FOR SELECT TO zx_fichaje_apertura_prueba USING (%s)',
      regla.tabla, regla.condicion);
  END LOOP;
END $politicas$;

CREATE POLICY zx_cotejo_apertura ON public.jornadas FOR SELECT TO zx_fichaje_cotejo_apertura_prueba USING (true);
CREATE POLICY zx_cotejo_apertura ON public.fichajes FOR SELECT TO zx_fichaje_cotejo_apertura_prueba USING (true);
CREATE POLICY zx_cotejo_apertura_limite ON public.jornadas AS RESTRICTIVE FOR SELECT TO zx_fichaje_cotejo_apertura_prueba
USING (empresa_id = 'allcalor-pruebas' AND (SELECT zx_fichaje_apertura_privada.cuenta()) IS NOT NULL);
CREATE POLICY zx_cotejo_apertura_limite ON public.fichajes AS RESTRICTIVE FOR SELECT TO zx_fichaje_cotejo_apertura_prueba
USING (empresa_id = 'allcalor-pruebas' AND (SELECT zx_fichaje_apertura_privada.cuenta()) IS NOT NULL);

-- Fija las expresiones efectivas con los tipos reales de las tablas en este catálogo.
DO $guardar_politicas$
DECLARE
  reglas jsonb;
BEGIN
  SELECT jsonb_object_agg(p.politica, p.reglas) INTO reglas FROM (
    SELECT polname AS politica, jsonb_object_agg(polrelid::regclass::text, pg_get_expr(polqual, polrelid)) AS reglas
      FROM pg_policy WHERE polname IN ('zx_apertura_limite', 'zx_cotejo_apertura_limite')
        AND polroles && ARRAY['zx_fichaje_apertura_prueba'::regrole::oid, 'zx_fichaje_cotejo_apertura_prueba'::regrole::oid]
      GROUP BY polname
  ) p;
  EXECUTE format('CREATE FUNCTION zx_fichaje_apertura_privada.politicas_instaladas() RETURNS jsonb
    LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS %L', format('SELECT %L::jsonb', reglas));
END $guardar_politicas$;
REVOKE ALL ON FUNCTION zx_fichaje_apertura_privada.politicas_instaladas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_apertura_privada.politicas_instaladas()
  TO zx_fichaje_apertura_prueba, zx_fichaje_cotejo_apertura_prueba;

-- Acredita que las tres lecturas cubren todo su ámbito, rechazando restricciones añadidas.
CREATE FUNCTION zx_fichaje_apertura_privada.fuentes_laborales_completas() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
  SELECT zx_fichaje_apertura_privada.cuenta() IS NOT NULL AND bool_and(
    row_security_active(t.tabla)
    AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla
      AND p.polname = 'zx_apertura_limite' AND NOT p.polpermissive AND p.polcmd = 'r'
      AND p.polroles = ARRAY['zx_fichaje_apertura_prueba'::regrole::oid]
      AND pg_get_expr(p.polqual, p.polrelid) = (zx_fichaje_apertura_privada.politicas_instaladas() -> 'zx_apertura_limite' ->> t.tabla::text))
    AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla
      AND p.polname = 'zx_apertura_lectura' AND p.polpermissive AND p.polcmd = 'r'
      AND p.polroles = ARRAY['zx_fichaje_apertura_prueba'::regrole::oid]
      AND pg_get_expr(p.polqual, p.polrelid) = 'true')
    AND NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polcmd IN ('r','*')
      AND NOT p.polpermissive AND p.polname <> 'zx_apertura_limite'
      AND (0 = ANY(p.polroles) OR 'zx_fichaje_apertura_prueba'::regrole::oid = ANY(p.polroles)))
  ) FROM (VALUES ('public.config_empresa'::regclass), ('public.horarios_usuario'::regclass),
                 ('public.festivos'::regclass)) t(tabla)
$fn$;
REVOKE ALL ON FUNCTION zx_fichaje_apertura_privada.fuentes_laborales_completas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_apertura_privada.fuentes_laborales_completas() TO zx_fichaje_apertura_prueba;

-- El dueño solo ve empresa y UUID, y la única salida es un booleano.
CREATE FUNCTION zx_fichaje_apertura_privada.uuids_libres(p_jornada uuid, p_entrada uuid) RETURNS boolean
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog SET row_security = on AS $fn$
  SELECT current_setting('transaction_isolation') = 'serializable'
    AND zx_fichaje_apertura_privada.cuenta() IS NOT NULL
    AND (SELECT bool_and(row_security_active(t.tabla)
      AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polname = 'zx_cotejo_apertura_limite'
        AND NOT p.polpermissive AND p.polcmd = 'r' AND p.polroles = ARRAY[current_user::regrole::oid]
        AND pg_get_expr(p.polqual, p.polrelid) = (zx_fichaje_apertura_privada.politicas_instaladas() -> 'zx_cotejo_apertura_limite' ->> t.tabla::text))
      AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polname = 'zx_cotejo_apertura'
        AND p.polpermissive AND p.polcmd = 'r' AND p.polroles = ARRAY[current_user::regrole::oid]
        AND pg_get_expr(p.polqual, p.polrelid) = 'true')
      AND NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polcmd IN ('r','*')
        AND NOT p.polpermissive AND p.polname <> 'zx_cotejo_apertura_limite'
        AND (0 = ANY(p.polroles) OR current_user::regrole::oid = ANY(p.polroles))))
      FROM (VALUES ('public.jornadas'::regclass), ('public.fichajes'::regclass)) t(tabla))
    AND NOT EXISTS (SELECT FROM public.jornadas WHERE empresa_id = 'allcalor-pruebas' AND operacion_id IN (p_jornada, p_entrada))
    AND NOT EXISTS (SELECT FROM public.fichajes WHERE empresa_id = 'allcalor-pruebas' AND operacion_id IN (p_jornada, p_entrada))
$fn$;
REVOKE ALL ON FUNCTION zx_fichaje_apertura_privada.uuids_libres(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_apertura_privada.uuids_libres(uuid, uuid) TO zx_fichaje_apertura_prueba;
GRANT CREATE ON SCHEMA zx_fichaje_apertura_privada TO zx_fichaje_cotejo_apertura_prueba;
GRANT zx_fichaje_cotejo_apertura_prueba TO CURRENT_USER WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
ALTER FUNCTION zx_fichaje_apertura_privada.uuids_libres(uuid, uuid) OWNER TO zx_fichaje_cotejo_apertura_prueba;
REVOKE zx_fichaje_cotejo_apertura_prueba FROM CURRENT_USER GRANTED BY CURRENT_USER;
REVOKE CREATE ON SCHEMA zx_fichaje_apertura_privada FROM zx_fichaje_cotejo_apertura_prueba;

CREATE POLICY zx_apertura_insertar ON public.jornadas FOR INSERT TO zx_fichaje_apertura_prueba WITH CHECK (true);
CREATE POLICY zx_apertura_limite_insertar ON public.jornadas AS RESTRICTIVE FOR INSERT TO zx_fichaje_apertura_prueba
WITH CHECK (empresa_id = 'allcalor-pruebas' AND usuario_id::text = (SELECT zx_fichaje_apertura_privada.cuenta())::text
  AND estado = 'abierta' AND salida IS NULL AND entrada IS NOT NULL AND created_at >= entrada
  AND fecha = (entrada AT TIME ZONE 'Europe/Madrid')::date
  AND zx_fichaje_apertura_privada.uuids_libres(operacion_id, operacion_id));
CREATE POLICY zx_apertura_insertar ON public.fichajes FOR INSERT TO zx_fichaje_apertura_prueba WITH CHECK (true);
CREATE POLICY zx_apertura_limite_insertar ON public.fichajes AS RESTRICTIVE FOR INSERT TO zx_fichaje_apertura_prueba
WITH CHECK (empresa_id = 'allcalor-pruebas' AND usuario_id::text = (SELECT zx_fichaje_apertura_privada.cuenta())::text
  AND tipo = 'entrada' AND created_at = fecha
  AND zx_fichaje_apertura_privada.uuids_libres(operacion_id, operacion_id) AND EXISTS (
    SELECT FROM public.jornadas j WHERE j.id = fichajes.jornada_id AND j.usuario_id = fichajes.usuario_id
      AND j.empresa_id = fichajes.empresa_id AND j.estado = 'abierta' AND j.entrada = fichajes.created_at
      AND j.operacion_id <> fichajes.operacion_id
  ));

-- Guardas de cierre: también se aplican si hay ACL públicas o permisos por defecto en el destino.
DO $verificar$
DECLARE
  rol regrole;
  objeto record;
BEGIN
  IF EXISTS (SELECT FROM pg_namespace n, aclexplode(n.nspacl) a
    WHERE n.oid = 'zx_fichaje_apertura_privada'::regnamespace
      AND a.grantee NOT IN (n.nspowner, 'zx_fichaje_apertura_prueba'::regrole, 'zx_fichaje_cotejo_apertura_prueba'::regrole)) THEN
    RAISE EXCEPTION 'ZX acceso no exclusivo al esquema de apertura';
  END IF;
  FOREACH rol IN ARRAY ARRAY['zx_fichaje_apertura_prueba'::regrole, 'zx_fichaje_cotejo_apertura_prueba'::regrole] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE oid = rol AND (rolcanlogin OR rolbypassrls OR rolsuper
       OR rolreplication OR rolcreatedb OR rolcreaterole OR rolinherit))
       OR EXISTS (SELECT FROM pg_auth_members WHERE member = rol OR (roleid = rol AND (set_option OR inherit_option)))
       OR EXISTS (SELECT FROM pg_namespace n WHERE has_schema_privilege(rol, n.oid, 'CREATE'))
       OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND c.relkind IN ('r','p','v','m','f')
           AND has_schema_privilege(rol, n.oid, 'USAGE') AND (
             has_table_privilege(rol, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
             OR has_any_column_privilege(rol, c.oid, 'UPDATE,REFERENCES')
             OR (c.oid NOT IN ('public.jornadas'::regclass, 'public.fichajes'::regclass)
               AND has_any_column_privilege(rol, c.oid, 'INSERT'))
             OR (c.oid NOT IN ('public.jornadas'::regclass, 'public.fichajes'::regclass)
               AND (rol = 'zx_fichaje_cotejo_apertura_prueba'::regrole OR
                 c.oid NOT IN ('public.config_empresa'::regclass, 'public.horarios_usuario'::regclass,
                   'public.festivos'::regclass, 'public.usuarios'::regclass))
               AND has_any_column_privilege(rol, c.oid, 'SELECT'))
             OR (rol = 'zx_fichaje_cotejo_apertura_prueba'::regrole AND has_any_column_privilege(rol, c.oid, 'INSERT'))
           ))
       OR EXISTS (SELECT FROM pg_attribute c, aclexplode(c.attacl) a
         WHERE c.attrelid IN ('public.jornadas'::regclass, 'public.fichajes'::regclass, 'public.config_empresa'::regclass,
           'public.horarios_usuario'::regclass, 'public.festivos'::regclass, 'public.usuarios'::regclass)
           AND a.grantee = 0)
       OR EXISTS (SELECT FROM pg_class c WHERE c.relkind = 'S' AND has_schema_privilege(rol, c.relnamespace, 'USAGE')
         AND (has_sequence_privilege(rol, c.oid, 'UPDATE,SELECT')
           OR (has_sequence_privilege(rol, c.oid, 'USAGE') AND
             (rol <> 'zx_fichaje_apertura_prueba'::regrole OR c.oid NOT IN
               (pg_get_serial_sequence('public.jornadas','id')::regclass, pg_get_serial_sequence('public.fichajes','id')::regclass))))) THEN
      RAISE EXCEPTION 'ZX privilegios efectivos excesivos de %', rol;
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT FROM (VALUES
      ('zx_identidad_privada.contexto_empresa(uuid)'),
      ('public.zx_historial_movimientos_pruebas_v1()'),
      ('zx_rls_privado.historial_movimientos_pruebas_v1()'),
      ('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'),
      ('zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'),
      ('zx_fichaje_apertura_privada.fuentes_laborales_completas()')
    ) AS esperado(firma) JOIN pg_proc p ON p.oid = to_regprocedure(esperado.firma)
    WHERE NOT has_schema_privilege('zx_fichaje_apertura_prueba', p.pronamespace, 'USAGE')
       OR NOT has_function_privilege('zx_fichaje_apertura_prueba', p.oid, 'EXECUTE')
  ) THEN RAISE EXCEPTION 'ZX permisos de ejecución requeridos incompletos'; END IF;
  FOR objeto IN SELECT p.oid, p.proowner, p.proacl FROM pg_proc p
    WHERE p.pronamespace = 'zx_fichaje_apertura_privada'::regnamespace LOOP
    IF EXISTS (SELECT FROM aclexplode(coalesce(objeto.proacl, acldefault('f', objeto.proowner))) a
      WHERE a.grantee NOT IN (objeto.proowner, 'zx_fichaje_apertura_prueba'::regrole, 'zx_fichaje_cotejo_apertura_prueba'::regrole)
         OR (a.grantee <> objeto.proowner AND a.is_grantable)) THEN
      RAISE EXCEPTION 'ZX ejecución no exclusiva en %', objeto.oid::regprocedure;
    END IF;
  END LOOP;
END $verificar$;
COMMIT;
