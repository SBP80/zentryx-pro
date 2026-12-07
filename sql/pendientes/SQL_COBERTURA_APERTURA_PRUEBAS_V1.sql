-- Propuesta para revisión. Solo Zentryx PRO Pruebas, sin datos ni permisos de escritura.
-- Requiere el rol de apertura autorizado y el diagnóstico de calendario de Pruebas.
BEGIN;

DO $guardia$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas')
     OR to_regprocedure('zx_rls_privado.estado_avisos_pruebas_v1()') IS NULL
     OR to_regrole('zx_fichaje_apertura_prueba') IS NULL THEN
    RAISE EXCEPTION 'Faltan los requisitos de instalación de ZX Fichaje Pruebas';
  END IF;
  IF to_regclass('public.config_control_fichaje') IS NOT NULL THEN
    RAISE EXCEPTION 'Revisar el objeto legado config_control_fichaje antes de instalar';
  END IF;
END $guardia$;

-- Solo las columnas de lectura acreditadas en el catálogo, con sus nombres y tipos canónicos.
-- CREATE falla si alguna tabla ya existe. En ese caso revisar el esquema, propietario y políticas.
CREATE TABLE public.control_fichajes_config (
  usuario_id text NOT NULL,
  activo boolean,
  hora_entrada time,
  hora_salida time,
  margen_entrada_min integer,
  margen_salida_min integer,
  max_descanso_min integer,
  max_comida_min integer,
  max_jornada_horas numeric
);

CREATE TABLE public.solicitudes_laborales (
  usuario_id text NOT NULL,
  estado text,
  tipo text,
  fecha_inicio date,
  fecha_fin date,
  hora_inicio time,
  hora_fin time
);

ALTER TABLE public.control_fichajes_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes_laborales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.control_fichajes_config, public.solicitudes_laborales
  FROM PUBLIC, anon, authenticated, service_role, zx_fichaje_apertura_prueba;

-- Lectura privada de la cuenta autenticada. El propietario conserva acceso completo a
-- las dos tablas canónicas. Si RLS llega a filtrar al propietario, la consulta falla.
CREATE FUNCTION zx_fichaje_privado.cobertura_apertura_pruebas_v1(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = '' SET row_security = off AS $lector$
DECLARE
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  sesion uuid;
  cuenta record;
  controles jsonb;
  solicitudes record;
  calendario jsonb;
BEGIN
  IF claims->>'role' IS DISTINCT FROM 'authenticated'
     OR claims->'is_anonymous' IS DISTINCT FROM 'false'::jsonb
     OR NOT coalesce((claims->>'session_id') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$', false)
     OR NOT coalesce((claims->>'sub') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$', false) THEN
    RAISE EXCEPTION 'Sesión o alcance no autorizado' USING ERRCODE = '42501';
  END IF;
  sesion := (claims->>'session_id')::uuid;
  SELECT x.usuario_id, x.empresa_id INTO STRICT cuenta
    FROM zx_identidad_privada.contexto_empresa(sesion) x
    WHERE x.empresa_id = 'allcalor-pruebas'
      AND lower(btrim(x.rol)) IN ('desarrollador', 'developer', 'dev')
      AND x.modulos->'inicio' = 'true'::jsonb AND x.modulos->'fichaje' = 'true'::jsonb
      AND x.modulos->'horas_extra' = 'true'::jsonb;
  IF current_setting('transaction_isolation') <> 'serializable' OR p_fecha IS NULL OR NOT isfinite(p_fecha) THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) INTO controles FROM (
    SELECT usuario_id, hora_entrada, hora_salida, margen_entrada_min AS margen_entrada,
      margen_salida_min AS margen_salida, max_descanso_min AS descanso_max,
      max_comida_min AS comida_max, max_jornada_horas AS jornada_max_horas
    FROM public.control_fichajes_config
    WHERE usuario_id = cuenta.usuario_id::text AND activo IS TRUE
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
    WHERE s.usuario_id = cuenta.usuario_id::text
      AND s.estado IS DISTINCT FROM 'pendiente' AND s.estado IS DISTINCT FROM 'rechazada'
      AND (p_fecha BETWEEN s.fecha_inicio AND s.fecha_fin OR s.fecha_inicio IS NULL OR s.fecha_fin IS NULL
        OR NOT isfinite(s.fecha_inicio) OR NOT isfinite(s.fecha_fin) OR s.fecha_fin < s.fecha_inicio);

  calendario := zx_rls_privado.estado_avisos_pruebas_v1();
  RETURN jsonb_build_object('usuario_id', cuenta.usuario_id, 'empresa_id', cuenta.empresa_id,
    'propietario', (claims->>'sub')::uuid, 'sesion_id', sesion, 'fecha', p_fecha, 'controles', controles,
    'sin_solicitudes_aplicables', solicitudes.sin_solicitudes_aplicables, 'intervalos_verificados', solicitudes.intervalos_verificados,
    'calendario_completo', coalesce(calendario->'calendario_completo_verificado' = 'true'::jsonb
      AND calendario->'calendario_oficial'->'verificado' = 'true'::jsonb
      AND calendario->>'fecha' = p_fecha::text, false),
    'festivo', calendario->'calendario_oficial'->'festivo_hoy');
EXCEPTION WHEN no_data_found OR too_many_rows THEN
  RAISE EXCEPTION 'Sesión o alcance no autorizado' USING ERRCODE = '42501';
END $lector$;

REVOKE ALL ON FUNCTION zx_fichaje_privado.cobertura_apertura_pruebas_v1(date)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_fichaje_apertura_prueba;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.cobertura_apertura_pruebas_v1(date) TO zx_fichaje_apertura_prueba;

COMMIT;
