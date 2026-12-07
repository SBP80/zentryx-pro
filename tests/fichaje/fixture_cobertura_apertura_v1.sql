-- Complemento de la base efímera. Solo identidades, permisos y datos ficticios.
CREATE TABLE public.config_empresa (empresa_id text, laboral jsonb);
CREATE TABLE public.horarios_usuario (usuario_id text, activo boolean, anio int, hora_entrada time,
  hora_salida time, descanso_min int, precio_extra_nocturna numeric, precio_extra numeric, laboral_meta jsonb,
  entrada text, salida text, hora_inicio text, hora_fin text, inicio_comida time, fin_comida time,
  pais text, comunidad text, provincia text, localidad text);
CREATE TABLE public.festivos (empresa_id text, fecha date, pais text, comunidad text, provincia text,
  localidad text, ambito text, tipo text, origen text, computa_extra boolean, anio integer, verificado boolean, fuente_url text);

CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;

CREATE OR REPLACE FUNCTION zx_identidad_privada.contexto_empresa(p_sesion uuid)
RETURNS TABLE(usuario_id uuid, empresa_id text, rol text, modulos jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE p_sesion WHEN '10000000-0000-4000-8000-000000000091' THEN '10000000-0000-4000-8000-000000000081'::uuid
      ELSE '10000000-0000-4000-8000-000000000082'::uuid END,
    'allcalor-pruebas'::text, 'desarrollador'::text, jsonb_build_object('inicio', true, 'fichaje', true,
      'horas_extra', current_setting('zx_fixture.sin_horas_extra', true) IS DISTINCT FROM '1')
  WHERE p_sesion::text = current_setting('zx_fixture.sesion', true)
    AND p_sesion::text = auth.jwt()->>'session_id'
    AND auth.jwt()->>'sub' = CASE p_sesion WHEN '10000000-0000-4000-8000-000000000091'
      THEN '10000000-0000-4000-8000-000000000071' ELSE '10000000-0000-4000-8000-000000000072' END
    AND p_sesion IN ('10000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-000000000092')
$$;

-- Solo se sustituyen los informes y la evidencia histórica, ajenos al verificador de calendario.
CREATE SCHEMA zx_rls_privado;
CREATE TABLE zx_fichaje_privado.condiciones_importacion (
  usuario_id uuid, empresa_id text, fecha date, revision int, verificado boolean, sin_ausencias boolean,
  festivo boolean, verificado_en timestamptz, evidencia text
);
CREATE FUNCTION zx_rls_privado.parte_semanal_propio_v2(date) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"dias":[]}'::jsonb $$;
CREATE FUNCTION zx_rls_privado.extras_semana_propia_v2(date) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"jornadas":[]}'::jsonb $$;
-- Marcador verificado en Pruebas. La tabla real de retos nunca interviene en el ensayo.
CREATE SCHEMA zx_fichaje_retos_prueba;
CREATE TABLE zx_fichaje_retos_prueba.retos (reto_id uuid PRIMARY KEY);

-- Simula un operador gestionado, sin superusuario/BYPASSRLS, con capacidad de instalar.
CREATE ROLE zx_fixture_instalador NOLOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS;
GRANT CREATE ON DATABASE zx_contexto_test TO zx_fixture_instalador;
GRANT CREATE ON SCHEMA public TO zx_fixture_instalador;
GRANT USAGE ON SCHEMA public, zx_identidad_privada, zx_rls_privado TO zx_fixture_instalador WITH GRANT OPTION;
GRANT SELECT ON public.config_empresa TO zx_fixture_instalador;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fixture_instalador WITH GRANT OPTION;
REVOKE ALL ON FUNCTION zx_rls_privado.parte_semanal_propio_v2(date), zx_rls_privado.extras_semana_propia_v2(date) FROM PUBLIC;

-- ACL observadas en Pruebas. Las vistas ficticias carecen de datos de una extensión real.
CREATE SCHEMA extensions;
CREATE VIEW extensions.pg_stat_statements AS SELECT 1 AS fixture;
CREATE VIEW extensions.pg_stat_statements_info AS SELECT 1 AS fixture;
GRANT SELECT ON extensions.pg_stat_statements, extensions.pg_stat_statements_info TO PUBLIC;
GRANT USAGE ON SCHEMA extensions TO zx_fixture_instalador WITH GRANT OPTION;
