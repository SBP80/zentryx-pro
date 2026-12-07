-- Retirada del lector privado. Conserva las tablas canónicas y sus datos.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
DO $guardia$
DECLARE
  propietario oid := to_regrole('zx_fichaje_cobertura_propietario');
  lector oid := to_regrole('zx_fichaje_cobertura_lector');
BEGIN
  IF current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
     OR (SELECT count(*) FROM public.config_empresa) <> 1
     OR NOT EXISTS (SELECT FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas')
     OR NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'zx_fichaje_retos_prueba' AND c.relname = 'retos' AND c.relkind = 'r')
     OR propietario IS NULL OR lector IS NULL
     OR NOT EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'zx_fichaje_cobertura_pruebas' AND p.proname = 'cobertura_apertura_pruebas_v1'
         AND p.pronargs = 1 AND p.proargtypes[0] = 'date'::regtype AND p.proowner = propietario)
     OR EXISTS (SELECT FROM pg_auth_members WHERE member IN (propietario, lector)
       OR (roleid IN (propietario, lector) AND (inherit_option OR set_option))) THEN
    RAISE EXCEPTION 'ZX destino, instalación o membresías incompatibles con la retirada';
  END IF;
END $guardia$;

-- La membresía temporal permite recuperar la propiedad de las dos funciones para retirarlas.
GRANT zx_fichaje_cobertura_propietario TO CURRENT_USER WITH SET FALSE, INHERIT TRUE, ADMIN FALSE;
ALTER FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) OWNER TO CURRENT_USER;
ALTER FUNCTION zx_fichaje_cobertura_pruebas.usuario_autorizado() OWNER TO CURRENT_USER;
REVOKE zx_fichaje_cobertura_propietario FROM CURRENT_USER GRANTED BY CURRENT_USER;
DROP POLICY zx_cobertura_cuenta_propia ON public.control_fichajes_config;
DROP POLICY zx_cobertura_cuenta_propia ON public.solicitudes_laborales;
DROP FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) RESTRICT;
DROP FUNCTION zx_fichaje_cobertura_pruebas.usuario_autorizado() RESTRICT;
DROP SCHEMA zx_fichaje_cobertura_pruebas RESTRICT;
REVOKE SELECT (usuario_id, activo, hora_entrada, hora_salida, margen_entrada_min, margen_salida_min,
  max_descanso_min, max_comida_min, max_jornada_horas) ON public.control_fichajes_config FROM zx_fichaje_cobertura_propietario;
REVOKE SELECT (usuario_id, estado, tipo, fecha_inicio, fecha_fin, hora_inicio, hora_fin)
  ON public.solicitudes_laborales FROM zx_fichaje_cobertura_propietario;
REVOKE EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid), zx_rls_privado.estado_avisos_pruebas_v1()
  FROM zx_fichaje_cobertura_propietario;
REVOKE USAGE ON SCHEMA public, zx_identidad_privada, zx_rls_privado FROM zx_fichaje_cobertura_propietario;
DROP ROLE zx_fichaje_cobertura_lector, zx_fichaje_cobertura_propietario;
COMMIT;
