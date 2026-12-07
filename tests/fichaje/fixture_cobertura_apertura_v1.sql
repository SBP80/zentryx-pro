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
RETURNS TABLE(usuario_id uuid, empresa_id text, rol text, modulos jsonb) LANGUAGE sql STABLE AS $$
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
GRANT USAGE ON SCHEMA auth TO zx_fichaje_apertura_prueba;
