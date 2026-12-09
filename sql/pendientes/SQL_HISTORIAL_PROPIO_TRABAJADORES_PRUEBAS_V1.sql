-- Ensayo de la consulta de historial propio, exclusivo de Supabase Pruebas.
BEGIN;
-- SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '8s';

DO $instalar$
DECLARE
  origen record;
  consulta text;
  guarda_piloto constant text := $piloto$WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb;$piloto$;
  guarda_trabajador constant text := $trabajador$WHERE x.empresa_id='allcalor-pruebas'
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb
 AND lower(btrim(x.rol)) IN ('usuario','gerente','supervisor','encargado','administrativo','comercial','tecnico','operario','oficina')
 AND x.permisos->'modulos'->'fichaje'='true'::jsonb;$trabajador$;
BEGIN
  IF current_user <> 'postgres'
    OR current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
    OR to_regclass('zx_fichaje_retos_prueba.retos') IS NULL
    OR row_security_active('public.config_empresa')
    OR NOT (SELECT count(*) = 1 AND bool_and(empresa_id = 'allcalor-pruebas') IS TRUE FROM public.config_empresa) THEN
    RAISE EXCEPTION 'ZX destino exclusivo de Pruebas no acreditado';
  END IF;

  IF EXISTS (SELECT FROM pg_roles WHERE rolcanlogin AND rolname IN (
    'zx_fichaje_escritura_prueba','zx_fichaje_transporte_prueba',
    'zx_fichaje_apertura_prueba','zx_fichaje_cierre_transaccional_prueba'))
    OR EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('public.jornadas'::regclass, 'public.fichajes'::regclass)
      AND (NOT c.relrowsecurity OR row_security_active(c.oid)
        OR has_any_column_privilege('authenticated', c.oid, 'SELECT')
        OR has_any_column_privilege('anon', c.oid, 'SELECT'))) THEN
    RAISE EXCEPTION 'ZX aislamiento previo de Fichaje no acreditado';
  END IF;

  SELECT p.prosrc, p.prosecdef, p.provolatile, p.proowner, p.proconfig INTO origen
    FROM pg_proc p WHERE p.oid = to_regprocedure('zx_rls_privado.historial_movimientos_pruebas_v1()');

  -- Reutiliza el cuerpo validado y cambia solo su filtro de elegibilidad.
  IF NOT FOUND OR origen.proowner <> 'postgres'::regrole OR NOT origen.prosecdef OR origen.provolatile <> 's'
    OR (origen.proconfig @> ARRAY['search_path=""','TimeZone=UTC']) IS NOT TRUE
    OR encode(sha256(convert_to(origen.prosrc, 'UTF8')), 'hex') <> 'a345b6f0955c0a2da163fe11098f5e23c817361b86decf4eb3e22542fa0cd2ff'
    OR strpos(origen.prosrc, guarda_piloto) = 0 THEN
    RAISE EXCEPTION 'ZX historial V1007 instalado distinto del validado';
  END IF;

  consulta := replace(origen.prosrc, guarda_piloto, guarda_trabajador);
  EXECUTE format($ddl$
    CREATE FUNCTION zx_rls_privado.historial_propio_pruebas_v1()
    RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET timezone = 'UTC' AS %L
  $ddl$, consulta);
END
$instalar$;

CREATE FUNCTION public.zx_historial_propio_pruebas_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $consulta$ SELECT zx_rls_privado.historial_propio_pruebas_v1() $consulta$;

REVOKE ALL ON FUNCTION zx_rls_privado.historial_propio_pruebas_v1(), public.zx_historial_propio_pruebas_v1()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION zx_rls_privado.historial_propio_pruebas_v1(), public.zx_historial_propio_pruebas_v1()
  TO authenticated;

DO $verificar$
BEGIN
  IF NOT has_schema_privilege('authenticated', 'zx_rls_privado', 'USAGE') OR EXISTS (
    SELECT FROM pg_proc p, LATERAL aclexplode(p.proacl) a
    WHERE p.oid IN ('public.zx_historial_propio_pruebas_v1()'::regprocedure,
      'zx_rls_privado.historial_propio_pruebas_v1()'::regprocedure)
    AND a.grantee <> p.proowner AND (a.grantee <> 'authenticated'::regrole OR a.is_grantable)
  ) OR EXISTS (
    SELECT FROM pg_roles r WHERE r.rolname IN ('anon','service_role','zx_fichaje_escritura_prueba',
      'zx_fichaje_transporte_prueba','zx_fichaje_apertura_prueba','zx_fichaje_cierre_transaccional_prueba')
    AND (has_function_privilege(r.oid, 'public.zx_historial_propio_pruebas_v1()', 'EXECUTE')
      OR has_function_privilege(r.oid, 'zx_rls_privado.historial_propio_pruebas_v1()', 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'ZX permisos de consulta propia no aislados';
  END IF;
END
$verificar$;

ROLLBACK;
