-- Ejecutar solo en zx_historial_test, desde el script de PostgreSQL efímero.
CREATE FUNCTION pg_temp.verificar(condicion boolean, caso text) RETURNS void LANGUAGE plpgsql
AS $prueba$
BEGIN
  IF condicion IS DISTINCT FROM true THEN RAISE EXCEPTION 'Fallo: %', caso; END IF;
  RAISE NOTICE 'OK %', caso;
END
$prueba$;

CREATE FUNCTION pg_temp.denegado(consulta text) RETURNS boolean LANGUAGE plpgsql
AS $prueba$
BEGIN
  EXECUTE consulta;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN RETURN true;
END
$prueba$;

CREATE FUNCTION pg_temp.sesion(cuenta integer, cuenta_sesion integer DEFAULT NULL, anonimo boolean DEFAULT false)
RETURNS void LANGUAGE sql AS $prueba$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', '20000000-0000-4000-8000-0000000000'||cuenta, 'role', 'authenticated',
    'session_id', '30000000-0000-4000-8000-0000000000'||coalesce(cuenta_sesion, cuenta),
    'is_anonymous', anonimo)::text, true);
$prueba$;

GRANT EXECUTE ON FUNCTION pg_temp.verificar(boolean,text), pg_temp.denegado(text)
  TO authenticated, anon, service_role, zx_fichaje_apertura_prueba;
GRANT EXECUTE ON FUNCTION pg_temp.sesion(integer,integer,boolean) TO authenticated;

-- El runner incluye aquí la fase de ensayo y la de instalación local.
CREATE TEMP VIEW catalogo_anterior AS
SELECT jsonb_build_object(
  'funciones', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
    FROM pg_proc p WHERE p.oid IN ('public.zx_historial_movimientos_pruebas_v1()'::regprocedure,
      'zx_rls_privado.historial_movimientos_pruebas_v1()'::regprocedure,
      'zx_identidad_privada.contexto_empresa(uuid)'::regprocedure)),
  'roles', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.oid) FROM pg_roles r),
  'membresias', (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) FROM pg_auth_members m),
  'tablas', (SELECT jsonb_agg(jsonb_build_array(c.oid, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity) ORDER BY c.oid)
    FROM pg_class c WHERE c.oid IN ('public.jornadas'::regclass, 'public.fichajes'::regclass, 'public.usuarios'::regclass)),
  'politicas', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_policy p),
  'jornadas', (SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.jornadas j),
  'fichajes', (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM public.fichajes f)
) AS estado;
CREATE TEMP TABLE antes AS TABLE catalogo_anterior;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT pg_temp.sesion(83);
SELECT public.zx_historial_movimientos_pruebas_v1() - 'leida_en' AS historial_piloto \gset
COMMIT;

\ir ensayo.sql
SELECT pg_temp.verificar(to_regprocedure('public.zx_historial_propio_pruebas_v1()') IS NULL
  AND to_regprocedure('zx_rls_privado.historial_propio_pruebas_v1()') IS NULL
  AND (SELECT estado FROM catalogo_anterior) = (SELECT estado FROM antes), 'rollback y catálogo original');

\ir instalacion.sql
SELECT pg_temp.verificar((SELECT estado FROM catalogo_anterior) = (SELECT estado FROM antes),
  'instalación sin cambios en funciones, ACL, roles, políticas ni datos históricos');
SELECT pg_temp.verificar(
  has_function_privilege('authenticated', 'public.zx_historial_propio_pruebas_v1()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.zx_historial_propio_pruebas_v1()', 'EXECUTE WITH GRANT OPTION')
  AND NOT EXISTS (SELECT FROM pg_proc WHERE proname IN ('zx_historial_propio_pruebas_v1', 'historial_propio_pruebas_v1')
    AND (pronargs <> 0 OR provolatile <> 's' OR proowner <> 'postgres'::regrole)),
  'RPC estable sin parámetros ni delegación');

BEGIN;
SET LOCAL ROLE authenticated;
SELECT pg_temp.sesion(81);
WITH respuesta AS MATERIALIZED (SELECT public.zx_historial_propio_pruebas_v1() AS j)
SELECT pg_temp.verificar(
  j @> '{"propietario":"20000000-0000-4000-8000-000000000081","usuario_id":"10000000-0000-4000-8000-000000000081",
    "empresa_id":"allcalor-pruebas","cobertura_completa":true,"escritura_permitida":false,
    "borrado_local_permitido":false,"sincronizacion_dispositivo_verificada":false}'
  AND jsonb_array_length(j->'jornadas') = 1
  AND j#>>'{jornadas,0,id}' = '40000000-0000-4000-8000-000000000081'
  AND j#>'{jornadas,0,eventos}' = '[
    {"id":"50000000-0000-4000-8000-000000000811","tipo":"entrada","fecha":"2025-12-01T08:00:00.123456Z"},
    {"id":"50000000-0000-4000-8000-000000000812","tipo":"salida","fecha":"2025-12-01T16:00:00.654321Z"}]',
  'usuario ordinario solo devuelve su jornada y sus movimientos de la empresa') FROM respuesta;

SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_movimientos_pruebas_v1()'),
  'un trabajador sigue sin acceso al RPC usado para autorizar el permiso offline');
SELECT pg_temp.verificar(pg_temp.denegado('SELECT usuario_id FROM public.jornadas')
  AND pg_temp.denegado('SELECT usuario_id FROM public.fichajes'), 'sin lectura directa de tablas');

SELECT pg_temp.sesion(82);
WITH respuesta AS MATERIALIZED (SELECT public.zx_historial_propio_pruebas_v1() AS j)
SELECT pg_temp.verificar(
  j->>'usuario_id' = '10000000-0000-4000-8000-000000000082' AND jsonb_array_length(j->'jornadas') = 1
  AND j#>>'{jornadas,0,id}' = '40000000-0000-4000-8000-000000000082'
  AND j#>>'{jornadas,0,eventos,0,id}' = '50000000-0000-4000-8000-000000000821',
  'operario distinto solo recibe su propia jornada') FROM respuesta;

SELECT pg_temp.sesion(82, 81);
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
  'otro usuario no puede usar la sesión ajena');
SELECT pg_temp.sesion(82, anonimo => true);
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
  'sesión anónima rechazada');
SET LOCAL request.jwt.claims = '{}';
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
  'sin identidad ni sesión rechazada');

DO $pruebas$
DECLARE cuenta integer;
BEGIN
  FOREACH cuenta IN ARRAY ARRAY[84,85,86,87,88] LOOP
    PERFORM pg_temp.sesion(cuenta);
    PERFORM pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
      'falta permiso booleano, rol permitido, cuenta activa o vínculo (' || cuenta || ')');
  END LOOP;
END
$pruebas$;

SELECT pg_temp.sesion(83);
SELECT pg_temp.verificar(public.zx_historial_movimientos_pruebas_v1() - 'leida_en' = :'historial_piloto'::jsonb,
  'resultado del piloto V1007 idéntico');
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
  'roles de piloto y trabajador conservan entradas separadas');

SET LOCAL ROLE anon;
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()')
  AND pg_temp.denegado('SELECT zx_rls_privado.historial_propio_pruebas_v1()'), 'sin EXECUTE para anon');
SET LOCAL ROLE service_role;
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'),
  'sin EXECUTE para service_role');
SET LOCAL ROLE zx_fichaje_apertura_prueba;
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()')
  AND pg_temp.denegado('SELECT zx_rls_privado.historial_propio_pruebas_v1()'), 'sin EXECUTE para apertura');
ROLLBACK;

BEGIN;
UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE id::text LIKE '%82';
UPDATE public.config_empresa SET modulos = modulos - 'horas_extra';
SET LOCAL ROLE authenticated;
SELECT pg_temp.sesion(82);
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'), 'sesión caducada rechazada');
SELECT pg_temp.sesion(81);
SELECT pg_temp.verificar((public.zx_historial_propio_pruebas_v1()->>'cobertura_completa')::boolean,
  'lectura de movimientos con Fichaje aunque Horas extra no esté habilitado');
RESET ROLE;
UPDATE public.config_empresa SET modulos = modulos - 'fichaje';
SET LOCAL ROLE authenticated;
SELECT pg_temp.verificar(pg_temp.denegado('SELECT public.zx_historial_propio_pruebas_v1()'), 'sin módulo de empresa Fichaje');
ROLLBACK;

BEGIN;
UPDATE public.fichajes SET fecha = NULL WHERE id = 812;
SET LOCAL ROLE authenticated;
SELECT pg_temp.sesion(81);
SELECT pg_temp.verificar(public.zx_historial_propio_pruebas_v1() @> '{"cobertura_completa":false,"jornadas":[]}',
  'una secuencia incoherente no se presenta como historial completo');
ROLLBACK;
