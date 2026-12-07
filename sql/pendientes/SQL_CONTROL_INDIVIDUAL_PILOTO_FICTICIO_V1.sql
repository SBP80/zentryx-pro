-- Preparado para revisión. Completar ambos SET LOCAL dentro de la transacción.
BEGIN;
-- SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';
-- SET LOCAL zx_fichaje.usuario_ficticio_id = '<uuid interno aprobado>';
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '8s';

DO $control$
DECLARE
  piloto uuid := nullif(current_setting('zx_fichaje.usuario_ficticio_id', true), '')::uuid;
BEGIN
  IF current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
    OR to_regclass('zx_fichaje_retos_prueba.retos') IS NULL
    OR row_security_active('public.config_empresa')
    OR (SELECT count(*) FROM public.config_empresa) <> 1
    OR NOT EXISTS (SELECT FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas'
      AND modulos @> '{"inicio":true,"fichaje":true,"horas_extra":true}') THEN
    RAISE EXCEPTION 'ZX destino exclusivo de Pruebas no acreditado';
  END IF;

  IF piloto IS NULL OR (SELECT count(*) FROM public.usuarios u
    JOIN zx_identidad_privada.vinculos v ON v.usuario_id = u.id
    JOIN auth.users a ON a.id = v.auth_user_id
    WHERE u.id = piloto AND u.empresa_id = 'allcalor-pruebas' AND u.activo IS TRUE AND lower(u.estado) = 'activo'
      AND lower(btrim(u.rol)) IN ('desarrollador', 'developer', 'dev')
      AND a.raw_app_meta_data @> '{"zx_piloto_ficticio":true}' AND a.is_anonymous IS FALSE
      AND a.email_confirmed_at IS NOT NULL AND (a.banned_until IS NULL OR a.banned_until <= clock_timestamp())) <> 1 THEN
    RAISE EXCEPTION 'ZX cuenta ficticia vinculada no acreditada';
  END IF;

  INSERT INTO public.control_fichajes_config (usuario_id, activo, hora_entrada, hora_salida,
    margen_entrada_min, margen_salida_min, max_descanso_min, max_comida_min, max_jornada_horas,
    avisar_usuario, avisar_admin, crear_incidencias, geolocalizacion_app_abierta)
  VALUES (piloto::text, true, time '08:00', time '17:00', 15, 15, 30, 60, 12, false, false, false, false)
  ON CONFLICT (usuario_id) DO NOTHING;

  IF NOT EXISTS (SELECT FROM public.control_fichajes_config WHERE usuario_id = piloto::text
    AND activo IS TRUE AND hora_entrada = time '08:00' AND hora_salida = time '17:00'
    AND margen_entrada_min = 15 AND margen_salida_min = 15 AND max_descanso_min = 30
    AND max_comida_min = 60 AND max_jornada_horas = 12 AND avisar_usuario IS FALSE
    AND avisar_admin IS FALSE AND crear_incidencias IS FALSE AND geolocalizacion_app_abierta IS FALSE) THEN
    RAISE EXCEPTION 'ZX control anterior distinto, conservar y revisar';
  END IF;
END $control$;

-- Solo en ensayo. Una instalación posterior requiere autorización expresa y COMMIT.
ROLLBACK;
