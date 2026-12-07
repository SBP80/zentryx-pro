-- Complemento de la base efímera. Solo identidades, permisos y datos ficticios.
ALTER TABLE public.horarios_usuario ADD COLUMN entrada text, ADD COLUMN salida text,
  ADD COLUMN hora_inicio text, ADD COLUMN hora_fin text, ADD COLUMN inicio_comida time, ADD COLUMN fin_comida time,
  ADD COLUMN pais text, ADD COLUMN comunidad text, ADD COLUMN provincia text, ADD COLUMN localidad text;
ALTER TABLE public.festivos ADD COLUMN anio integer, ADD COLUMN verificado boolean, ADD COLUMN fuente_url text;

CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;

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

-- Modelo ficticio del contrato de lectura. Los tipos de id se varían deliberadamente.
CREATE TABLE public.control_fichajes_config (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id text NOT NULL, activo boolean, hora_entrada time, hora_salida time,
  margen_entrada_min integer, margen_salida_min integer, max_descanso_min integer,
  max_comida_min integer, max_jornada_horas numeric
);
CREATE INDEX fixture_control_usuario_idx ON public.control_fichajes_config(usuario_id);
CREATE TABLE public.solicitudes_laborales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), usuario_id text NOT NULL, estado text, tipo text,
  fecha_inicio date, fecha_fin date, hora_inicio time, hora_fin time, nota_fixture text
);
ALTER TABLE public.control_fichajes_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes_laborales ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_solicitudes_existe ON public.solicitudes_laborales FOR SELECT TO authenticated USING (false);

-- Simula un operador gestionado, sin superusuario/BYPASSRLS, con capacidad de instalar.
CREATE ROLE zx_fixture_instalador NOLOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS;
GRANT CREATE ON DATABASE zx_contexto_test TO zx_fixture_instalador;
GRANT USAGE ON SCHEMA public, zx_identidad_privada, zx_rls_privado TO zx_fixture_instalador WITH GRANT OPTION;
GRANT SELECT ON public.config_empresa TO zx_fixture_instalador;
ALTER TABLE public.control_fichajes_config OWNER TO zx_fixture_instalador;
ALTER TABLE public.solicitudes_laborales OWNER TO zx_fixture_instalador;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fixture_instalador WITH GRANT OPTION;
REVOKE ALL ON FUNCTION zx_rls_privado.parte_semanal_propio_v2(date), zx_rls_privado.extras_semana_propia_v2(date) FROM PUBLIC;
