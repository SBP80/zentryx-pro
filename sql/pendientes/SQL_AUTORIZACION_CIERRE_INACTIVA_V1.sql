-- Propuesta pendiente. Solo Supabase Zentryx PRO Pruebas. Ver procedimiento antes de ejecutar.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';

-- Políticas exclusivas acreditadas en el preflight de Pruebas. Las compartidas se conservan.
DO $guardia$
DECLARE
  cierre oid := to_regrole('zx_fichaje_cierre_prueba');
  tabla regclass;
  exclusiva record;
  exclusivas oid[] := ARRAY[]::oid[];
  compartidas oid[] := ARRAY[]::oid[];
  politica oid;
  operador oid := current_user::regrole;
  base oid := (SELECT oid FROM pg_database WHERE datname = current_database());
  ambito constant text := '(empresa_id = ''allcalor-pruebas''::text)';
  tablas constant regclass[] := ARRAY['public.jornadas'::regclass, 'public.fichajes'::regclass, 'public.horas_extra_pro'::regclass];
  columnas_jornada text[];
  columnas_extra text[];
BEGIN
  IF current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
     OR to_regclass('zx_fichaje_retos_prueba.retos') IS NULL
     OR row_security_active('public.config_empresa')
     OR (SELECT count(*) FROM public.config_empresa) <> 1
     OR NOT EXISTS (SELECT FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas') THEN
    RAISE EXCEPTION 'ZX destino exclusivo de Pruebas no acreditado';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE oid = cierre AND NOT
       (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit))
     OR EXISTS (SELECT FROM pg_auth_members WHERE member = cierre OR (roleid = cierre AND (set_option OR inherit_option)))
     OR to_regnamespace('zx_fichaje_cierre_privado') IS NOT NULL THEN
    RAISE EXCEPTION 'ZX rol inactivo de cierre incompatible o instalación previa';
  END IF;
  IF EXISTS (
    SELECT FROM (VALUES
      ('zx_identidad_privada.contexto_empresa(uuid)', true),
      ('zx_fichaje_apertura_privada.cuenta()', false)
    ) f(firma, definer)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f.firma)
    WHERE p.prosecdef IS DISTINCT FROM f.definer
      OR NOT has_schema_privilege(p.pronamespace, 'USAGE WITH GRANT OPTION')
      OR NOT has_function_privilege(p.oid, 'EXECUTE WITH GRANT OPTION')
  ) THEN RAISE EXCEPTION 'ZX dependencias instaladas o facultad de delegar incompatibles'; END IF;

  LOCK TABLE public.jornadas, public.fichajes, public.horas_extra_pro IN SHARE ROW EXCLUSIVE MODE;
  FOREACH tabla IN ARRAY tablas LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid = tabla AND relkind = 'r' AND relrowsecurity AND relowner = operador)
       OR EXISTS (SELECT FROM pg_inherits WHERE inhparent = tabla OR inhrelid = tabla) THEN
      RAISE EXCEPTION 'ZX propietario, RLS o herencia incompatibles en %', tabla;
    END IF;
  END LOOP;
  IF pg_get_serial_sequence('public.fichajes', 'id') IS NULL
     OR pg_get_serial_sequence('public.horas_extra_pro', 'id') IS NOT NULL
     OR NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = 'public.horas_extra_pro'::regclass
       AND a.attname = 'jornada_id_num' AND a.atttypid = 'bigint'::regtype AND a.attgenerated <> '' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
       WHERE i.indrelid = 'public.fichajes'::regclass AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate
         AND i.indnkeyatts = 1 AND i.indpred IS NULL AND a.attname = 'operacion_id' AND a.atttypid = 'uuid'::regtype) THEN
    RAISE EXCEPTION 'ZX secuencia, UUID único o enlace de horas extra incompatibles';
  END IF;

  FOR exclusiva IN SELECT relacion::regclass AS tabla, nombre, comando::"char" AS comando FROM (VALUES
    ('public.fichajes', 'zx_cierre_fichajes_prueba', 'r'),
    ('public.jornadas', 'zx_cierre_jornadas_prueba', 'r'),
    ('public.jornadas', 'zx_cierre_jornadas_update_prueba', 'w'),
    ('public.horas_extra_pro', 'zx_cierre_extra_prueba', 'r'),
    ('public.horas_extra_pro', 'zx_cierre_extra_insert_prueba', 'a'),
    ('public.horas_extra_pro', 'zx_cierre_extra_update_prueba', 'w'),
    ('public.horas_extra_pro', 'zx_cierre_extra_delete_prueba', 'd')
  ) p(relacion, nombre, comando) LOOP
    SELECT p.oid INTO politica FROM pg_policy p WHERE p.polrelid = exclusiva.tabla AND p.polname = exclusiva.nombre
      AND p.polcmd = exclusiva.comando AND p.polpermissive AND p.polroles = ARRAY[cierre];
    IF NOT FOUND THEN RAISE EXCEPTION 'ZX política exclusiva de cierre inesperada en %: %', exclusiva.tabla, exclusiva.nombre; END IF;
    exclusivas := array_append(exclusivas, politica);
  END LOOP;
  FOR exclusiva IN SELECT relacion::regclass AS tabla, nombre FROM (VALUES
    ('public.fichajes', 'zx_fichajes_ambito_pruebas_v1001'),
    ('public.jornadas', 'zx_jornadas_ambito_pruebas_v1001'),
    ('public.horas_extra_pro', 'zx_extra_ambito_pruebas_v1001')
  ) p(relacion, nombre) LOOP
    SELECT p.oid INTO politica FROM pg_policy p WHERE p.polrelid = exclusiva.tabla AND p.polname = exclusiva.nombre
      AND NOT p.polpermissive AND p.polcmd IN ('r', '*') AND cierre = ANY(p.polroles) AND cardinality(p.polroles) > 1
      AND pg_get_expr(p.polqual, p.polrelid) = ambito
      AND (p.polwithcheck IS NULL OR pg_get_expr(p.polwithcheck, p.polrelid) = ambito);
    IF NOT FOUND THEN RAISE EXCEPTION 'ZX restricción compartida incompatible en %: %', exclusiva.tabla, exclusiva.nombre; END IF;
    compartidas := array_append(compartidas, politica);
  END LOOP;
  IF EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = ANY(tablas) AND NOT p.polpermissive
    AND (0 = ANY(p.polroles) OR cierre = ANY(p.polroles)) AND p.oid <> ALL(compartidas)) THEN
    RAISE EXCEPTION 'ZX política restrictiva adicional aplicable al cierre';
  END IF;

  -- Las referencias compartidas muestran ACL, políticas, propiedad y otras dependencias del rol.
  IF EXISTS (SELECT FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = cierre
    AND (d.dbid <> base OR NOT (
      (d.classid = 'pg_policy'::regclass AND d.objid = ANY(exclusivas || compartidas) AND d.deptype = 'r')
      OR (d.classid = 'pg_class'::regclass AND d.deptype = 'a' AND
        (d.objid = ANY(tablas) OR d.objid = pg_get_serial_sequence('public.fichajes', 'id')::regclass))
      OR (d.classid = 'pg_namespace'::regclass AND d.deptype = 'a'
        AND d.objid IN ('public'::regnamespace, 'zx_identidad_privada'::regnamespace, 'zx_fichaje_apertura_privada'::regnamespace))
    ))) THEN RAISE EXCEPTION 'ZX dependencia previa del rol de cierre fuera del catálogo acreditado'; END IF;

  IF EXISTS (SELECT FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = ANY(tablas) AND a.grantee = cierre
      AND (a.grantor <> operador OR a.is_grantable OR a.privilege_type NOT IN ('SELECT', 'INSERT', 'DELETE')
        OR (a.privilege_type <> 'SELECT' AND c.oid <> 'public.horas_extra_pro'::regclass)))
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a
       WHERE c.oid = ANY(tablas) AND a.grantee = cierre AND a.privilege_type = 'SELECT') <> 3
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a
       WHERE c.oid = 'public.horas_extra_pro'::regclass AND a.grantee = cierre AND a.privilege_type IN ('INSERT', 'DELETE')) <> 2
     OR EXISTS (SELECT FROM pg_attribute c, aclexplode(c.attacl) a WHERE c.attrelid = ANY(tablas) AND a.grantee = cierre
       AND (a.grantor <> operador OR a.is_grantable OR a.privilege_type <> 'UPDATE'
         OR c.attrelid NOT IN ('public.jornadas'::regclass, 'public.horas_extra_pro'::regclass))) THEN
    RAISE EXCEPTION 'ZX ACL previas de cierre fuera del catálogo acreditado';
  END IF;
  SELECT array_agg(c.attname::text ORDER BY c.attname) FILTER (WHERE c.attrelid = 'public.jornadas'::regclass),
         array_agg(c.attname::text ORDER BY c.attname) FILTER (WHERE c.attrelid = 'public.horas_extra_pro'::regclass)
    INTO columnas_jornada, columnas_extra
    FROM pg_attribute c, aclexplode(c.attacl) a WHERE c.attrelid = ANY(tablas) AND a.grantee = cierre;
  IF columnas_extra IS DISTINCT FROM ARRAY['horas_decimal','importe','minutos','observacion','precio_hora','tipo']
     OR cardinality(columnas_jornada) IS DISTINCT FROM 18
     OR NOT (columnas_jornada @> ARRAY['km_entrada','km_salida','vehiculo_id','vehiculo_matricula'])
     OR NOT (columnas_jornada <@ ARRAY['estado','salida','segundos_trabajados','segundos_descanso','segundos_comida',
       'segundos_objetivo','segundos_extra','segundos_faltantes','minutos_trabajados','minutos_descanso','minutos_comida',
       'minutos_objetivo','minutos_extra','minutos_faltantes','horas_extra','km_entrada','km_salida','vehiculo_id','vehiculo_matricula']) THEN
    RAISE EXCEPTION 'ZX UPDATE previo de cierre fuera del catálogo acreditado';
  END IF;

  FOR exclusiva IN SELECT polrelid::regclass AS tabla, polname FROM pg_policy WHERE oid = ANY(exclusivas) LOOP
    EXECUTE format('DROP POLICY %I ON %s', exclusiva.polname, exclusiva.tabla);
  END LOOP;
  REVOKE SELECT ON public.jornadas, public.fichajes, public.horas_extra_pro
    FROM zx_fichaje_cierre_prueba GRANTED BY CURRENT_USER RESTRICT;
  REVOKE INSERT, DELETE ON public.horas_extra_pro FROM zx_fichaje_cierre_prueba GRANTED BY CURRENT_USER RESTRICT;
  REVOKE UPDATE (horas_decimal, importe, minutos, observacion, precio_hora, tipo) ON public.horas_extra_pro
    FROM zx_fichaje_cierre_prueba GRANTED BY CURRENT_USER RESTRICT;
  REVOKE UPDATE (km_entrada, km_salida, vehiculo_id, vehiculo_matricula) ON public.jornadas
    FROM zx_fichaje_cierre_prueba GRANTED BY CURRENT_USER RESTRICT;
END $guardia$;

CREATE SCHEMA zx_fichaje_cierre_privado;
REVOKE ALL ON SCHEMA zx_fichaje_cierre_privado FROM PUBLIC;
GRANT USAGE ON SCHEMA public, zx_identidad_privada, zx_fichaje_apertura_privada, zx_fichaje_cierre_privado
  TO zx_fichaje_cierre_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid), zx_fichaje_apertura_privada.cuenta()
  TO zx_fichaje_cierre_prueba;

-- El ADMIN original permite crear una segunda membresía, identificada por su otorgante.
DO $delegar_cotejo$
DECLARE
  operador regrole := current_user::regrole;
  propietario oid := 'zx_fichaje_cotejo_apertura_prueba'::regrole;
  funcion regprocedure := 'zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'::regprocedure;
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
    RAISE EXCEPTION 'ZX delegación administrativa de cotejo no acreditada';
  END IF;

  membresias := ARRAY(SELECT m FROM pg_auth_members m WHERE m.roleid = propietario ORDER BY m.oid);
  SELECT p.proacl INTO acl_original FROM pg_proc p WHERE p.oid = funcion AND p.proowner = propietario AND p.prosecdef;
  IF acl_original IS NULL OR EXISTS (SELECT FROM aclexplode(acl_original) WHERE grantee = 0) THEN
    RAISE EXCEPTION 'ZX propietario o permisos de cotejo incompatibles';
  END IF;
  acl_esperada := acl_original || makeaclitem('zx_fichaje_cierre_prueba'::regrole, propietario, 'EXECUTE', false);

  GRANT zx_fichaje_cotejo_apertura_prueba TO CURRENT_USER
    WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY CURRENT_USER;
  SET LOCAL ROLE zx_fichaje_cotejo_apertura_prueba;
  GRANT EXECUTE ON FUNCTION zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)
    TO zx_fichaje_cierre_prueba;
  EXECUTE format('SET LOCAL ROLE %s', operador);
  REVOKE zx_fichaje_cotejo_apertura_prueba FROM CURRENT_USER GRANTED BY CURRENT_USER;

  IF membresias IS DISTINCT FROM ARRAY(SELECT m FROM pg_auth_members m WHERE m.roleid = propietario ORDER BY m.oid)
     OR pg_has_role(propietario, 'SET,USAGE')
     OR NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = funcion AND p.proowner = propietario
       AND p.proacl @> acl_esperada AND p.proacl <@ acl_esperada
       AND cardinality(p.proacl) = cardinality(acl_esperada)) THEN
    RAISE EXCEPTION 'ZX restauración de membresías o permisos de cotejo no acreditada';
  END IF;
END $delegar_cotejo$;

-- Los predicados restrictivos limitan también las políticas permisivas preexistentes.
DO $politicas$
DECLARE
  tabla regclass;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['public.jornadas'::regclass, 'public.fichajes'::regclass, 'public.horas_extra_pro'::regclass] LOOP
    EXECUTE format('CREATE POLICY zx_cierre_cuenta ON %s AS RESTRICTIVE FOR ALL TO zx_fichaje_cierre_prueba
      USING (empresa_id = ''allcalor-pruebas'' AND usuario_id::text = (SELECT zx_fichaje_apertura_privada.cuenta())::text)', tabla);
    EXECUTE format('CREATE POLICY zx_cierre_lectura ON %s FOR SELECT TO zx_fichaje_cierre_prueba USING (true)', tabla);
  END LOOP;
END $politicas$;

-- Acredita las lecturas completas del propio ámbito antes de calcular el cierre.
DO $lecturas$
DECLARE
  reglas jsonb;
BEGIN
  SELECT jsonb_object_agg(polrelid::regclass::text, pg_get_expr(polqual, polrelid)) INTO reglas
  FROM pg_policy WHERE polname = 'zx_cierre_cuenta' AND polroles = ARRAY['zx_fichaje_cierre_prueba'::regrole::oid];
  EXECUTE format($ddl$
    CREATE FUNCTION zx_fichaje_cierre_privado.lecturas_completas() RETURNS boolean
    LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
      SELECT current_user = 'zx_fichaje_cierre_prueba' AND zx_fichaje_apertura_privada.cuenta() IS NOT NULL
        AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = current_user::regrole)
        AND bool_and(row_security_active(t.tabla)
          AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polname = 'zx_cierre_cuenta'
            AND NOT p.polpermissive AND p.polcmd = '*' AND p.polwithcheck IS NULL AND p.polroles = ARRAY[current_user::regrole::oid]
            AND pg_get_expr(p.polqual, p.polrelid) = (%L::jsonb ->> t.tabla::text))
          AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polname = 'zx_cierre_lectura'
            AND p.polpermissive AND p.polcmd = 'r' AND p.polroles = ARRAY[current_user::regrole::oid]
            AND pg_get_expr(p.polqual, p.polrelid) = 'true')
          AND EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polname = t.compartida
            AND NOT p.polpermissive AND p.polcmd IN ('r','*') AND cardinality(p.polroles) > 1
            AND current_user::regrole::oid = ANY(p.polroles)
            AND pg_get_expr(p.polqual, p.polrelid) = '(empresa_id = ''allcalor-pruebas''::text)'
            AND (p.polwithcheck IS NULL OR pg_get_expr(p.polwithcheck, p.polrelid) = '(empresa_id = ''allcalor-pruebas''::text)'))
          AND NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.tabla AND p.polcmd IN ('r','*')
            AND NOT p.polpermissive AND p.polname NOT IN ('zx_cierre_cuenta', t.compartida)
            AND (0 = ANY(p.polroles) OR current_user::regrole::oid = ANY(p.polroles))))
      FROM (VALUES ('public.jornadas'::regclass, 'zx_jornadas_ambito_pruebas_v1001'),
        ('public.fichajes'::regclass, 'zx_fichajes_ambito_pruebas_v1001'),
        ('public.horas_extra_pro'::regclass, 'zx_extra_ambito_pruebas_v1001')) t(tabla, compartida)
    $fn$
  $ddl$, reglas);
END $lecturas$;
REVOKE ALL ON FUNCTION zx_fichaje_cierre_privado.lecturas_completas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_cierre_privado.lecturas_completas() TO zx_fichaje_cierre_prueba;

-- Las consultas internas conservan RLS. VOLATILE permite ver una fila previa del mismo INSERT.
CREATE FUNCTION zx_fichaje_cierre_privado.sin_salida(p_jornada bigint) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
  SELECT NOT EXISTS (SELECT FROM public.fichajes WHERE jornada_id = p_jornada AND tipo = 'salida')
$fn$;
CREATE FUNCTION zx_fichaje_cierre_privado.sin_extra(p_jornada bigint) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
  SELECT NOT EXISTS (SELECT FROM public.horas_extra_pro WHERE jornada_id_num = p_jornada)
$fn$;
REVOKE ALL ON FUNCTION zx_fichaje_cierre_privado.sin_salida(bigint), zx_fichaje_cierre_privado.sin_extra(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zx_fichaje_cierre_privado.sin_salida(bigint), zx_fichaje_cierre_privado.sin_extra(bigint) TO zx_fichaje_cierre_prueba;

CREATE POLICY zx_cierre_salida ON public.fichajes FOR INSERT TO zx_fichaje_cierre_prueba WITH CHECK (true);
CREATE POLICY zx_cierre_salida_limite ON public.fichajes AS RESTRICTIVE FOR INSERT TO zx_fichaje_cierre_prueba
WITH CHECK ((SELECT zx_fichaje_cierre_privado.lecturas_completas()) AND tipo = 'salida' AND fecha = created_at
  AND zx_fichaje_apertura_privada.uuids_libres(operacion_id, operacion_id)
  AND EXISTS (SELECT FROM public.jornadas j
    WHERE j.id = fichajes.jornada_id AND j.usuario_id = fichajes.usuario_id AND j.empresa_id = fichajes.empresa_id
      AND j.estado = 'abierta' AND j.salida IS NULL AND j.entrada < fichajes.created_at
      AND j.fecha = (fichajes.created_at AT TIME ZONE 'Europe/Madrid')::date)
  AND zx_fichaje_cierre_privado.sin_salida(jornada_id));

CREATE POLICY zx_cierre_jornada ON public.jornadas FOR UPDATE TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_jornada_limite ON public.jornadas AS RESTRICTIVE FOR UPDATE TO zx_fichaje_cierre_prueba
USING (estado = 'abierta' AND salida IS NULL)
WITH CHECK ((SELECT zx_fichaje_cierre_privado.lecturas_completas()) AND current_setting('transaction_isolation') = 'serializable' AND estado = 'cerrada' AND salida IS NOT NULL
  AND EXISTS (SELECT FROM public.fichajes f
    WHERE f.jornada_id = jornadas.id AND f.usuario_id = jornadas.usuario_id AND f.empresa_id = jornadas.empresa_id
      AND f.tipo = 'salida' AND f.created_at = jornadas.salida AND f.fecha = jornadas.salida));

CREATE POLICY zx_cierre_extra ON public.horas_extra_pro FOR INSERT TO zx_fichaje_cierre_prueba WITH CHECK (true);
CREATE POLICY zx_cierre_extra_limite ON public.horas_extra_pro AS RESTRICTIVE FOR INSERT TO zx_fichaje_cierre_prueba
WITH CHECK ((SELECT zx_fichaje_cierre_privado.lecturas_completas()) AND current_setting('transaction_isolation') = 'serializable' AND estado = 'pendiente_trabajador'
  AND EXISTS (SELECT FROM public.jornadas j WHERE j.id = horas_extra_pro.jornada_id_num
    AND j.usuario_id = horas_extra_pro.usuario_id AND j.empresa_id = horas_extra_pro.empresa_id
    AND j.estado = 'cerrada' AND j.salida IS NOT NULL AND j.fecha = horas_extra_pro.fecha
    AND horas_extra_pro.minutos > 0 AND horas_extra_pro.minutos = j.horas_extra
    AND horas_extra_pro.tipo = CASE WHEN j.es_festivo THEN 'festivo' ELSE 'normal' END)
  AND zx_fichaje_cierre_privado.sin_extra(jornada_id_num));

DO $permisos$
DECLARE
  cierre oid := 'zx_fichaje_cierre_prueba'::regrole;
  secuencia regclass := pg_get_serial_sequence('public.fichajes', 'id');
  regla record;
BEGIN
  FOR regla IN SELECT relacion::regclass AS tabla, permiso, string_to_array(columnas, ', ') AS columnas
    FROM (VALUES
      ('public.jornadas', 'SELECT', 'id, usuario_id, empresa_id, usuario, nombre, operacion_id, estado, fecha, entrada, salida, es_festivo, tipo_festivo, tipo_ausencia, solicitud_id, minutos_justificados, config_origen, segundos_objetivo, config_minutos_dia, config_precio_extra, config_precio_extra_festiva, horas_extra'),
      ('public.jornadas', 'UPDATE', 'estado, salida, segundos_trabajados, segundos_descanso, segundos_comida, segundos_objetivo, segundos_extra, segundos_faltantes, minutos_trabajados, minutos_descanso, minutos_comida, minutos_objetivo, minutos_extra, minutos_faltantes, horas_extra'),
      ('public.fichajes', 'SELECT', 'id, usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id'),
      ('public.fichajes', 'INSERT', 'usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id, usuario, nombre'),
      ('public.horas_extra_pro', 'SELECT', 'id, jornada_id_num, usuario_id, empresa_id'),
      ('public.horas_extra_pro', 'INSERT', 'usuario_id, empresa_id, jornada_id, fecha, tipo, minutos, horas_decimal, precio_hora, importe, estado, usuario, nombre')
    ) v(relacion, permiso, columnas)
  LOOP
    EXECUTE format('GRANT %s (%s) ON %s TO zx_fichaje_cierre_prueba',
      regla.permiso, array_to_string(regla.columnas, ', '), regla.tabla);
    IF EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = regla.tabla AND a.attnum > 0 AND NOT a.attisdropped
      AND (has_column_privilege(cierre, regla.tabla, a.attnum, regla.permiso) IS DISTINCT FROM (a.attname = ANY(regla.columnas))
        OR has_column_privilege(cierre, regla.tabla, a.attnum, regla.permiso || ' WITH GRANT OPTION'))) THEN
      RAISE EXCEPTION 'ZX permisos por columna incompatibles en % (%)', regla.tabla, regla.permiso;
    END IF;
  END LOOP;
  EXECUTE format('GRANT USAGE ON SEQUENCE %s TO zx_fichaje_cierre_prueba', secuencia);

  IF NOT has_sequence_privilege(cierre, secuencia, 'USAGE')
     OR EXISTS (SELECT FROM pg_namespace n WHERE has_schema_privilege(cierre, n.oid, 'CREATE'))
     OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND c.relkind IN ('r','p','v','m','f')
        AND has_schema_privilege(cierre, n.oid, 'USAGE') AND (
          has_table_privilege(cierre, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
          OR has_any_column_privilege(cierre, c.oid, 'REFERENCES')
          OR (c.oid <> 'public.jornadas'::regclass AND has_any_column_privilege(cierre, c.oid, 'UPDATE'))
          OR (c.oid NOT IN ('public.fichajes'::regclass, 'public.horas_extra_pro'::regclass)
            AND has_any_column_privilege(cierre, c.oid, 'INSERT'))
          OR (c.oid NOT IN ('public.jornadas'::regclass, 'public.fichajes'::regclass, 'public.horas_extra_pro'::regclass)
            AND has_any_column_privilege(cierre, c.oid, 'SELECT'))))
     OR EXISTS (SELECT FROM pg_class c WHERE c.relkind = 'S' AND has_schema_privilege(cierre, c.relnamespace, 'USAGE')
       AND (has_sequence_privilege(cierre, c.oid, 'SELECT,UPDATE,USAGE WITH GRANT OPTION')
         OR (c.oid <> secuencia AND has_sequence_privilege(cierre, c.oid, 'USAGE'))))
     OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname LIKE 'zx!_%' ESCAPE '!' AND has_schema_privilege(cierre, n.oid, 'USAGE')
         AND has_function_privilege(cierre, p.oid, 'EXECUTE') AND p.oid NOT IN (
           'zx_identidad_privada.contexto_empresa(uuid)'::regprocedure, 'zx_fichaje_apertura_privada.cuenta()'::regprocedure,
           'zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'::regprocedure,
           'zx_fichaje_cierre_privado.lecturas_completas()'::regprocedure, 'zx_fichaje_cierre_privado.sin_salida(bigint)'::regprocedure,
           'zx_fichaje_cierre_privado.sin_extra(bigint)'::regprocedure))
     OR EXISTS (SELECT FROM pg_proc p WHERE p.oid IN (
       to_regprocedure('public.zx_historial_movimientos_pruebas_v1()'),
       to_regprocedure('zx_rls_privado.historial_movimientos_pruebas_v1()'),
       to_regprocedure('zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'))
       AND has_schema_privilege(cierre, p.pronamespace, 'USAGE') AND has_function_privilege(cierre, p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'ZX privilegios efectivos de cierre incompatibles';
  END IF;
  IF EXISTS (SELECT FROM pg_namespace n, aclexplode(n.nspacl) a
    WHERE n.oid = 'zx_fichaje_cierre_privado'::regnamespace
      AND a.grantee <> n.nspowner AND (a.grantee <> cierre OR a.is_grantable))
     OR EXISTS (SELECT FROM pg_proc p, aclexplode(p.proacl) a
       WHERE p.pronamespace = 'zx_fichaje_cierre_privado'::regnamespace
         AND a.grantee <> p.proowner AND (a.grantee <> cierre OR a.is_grantable))
     OR EXISTS (SELECT FROM pg_proc p WHERE p.oid IN
       ('zx_identidad_privada.contexto_empresa(uuid)'::regprocedure, 'zx_fichaje_apertura_privada.cuenta()'::regprocedure,
        'zx_fichaje_apertura_privada.uuids_libres(uuid,uuid)'::regprocedure)
       AND has_function_privilege(cierre, p.oid, 'EXECUTE WITH GRANT OPTION')) THEN
    RAISE EXCEPTION 'ZX permisos privados de cierre incompatibles';
  END IF;
END $permisos$;
COMMIT;
