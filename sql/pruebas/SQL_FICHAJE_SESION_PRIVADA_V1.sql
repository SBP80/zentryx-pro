-- CANDIDATO V1. Exclusivo del entorno Fichaje de pruebas.
-- El administrador de Auth es propietario de auth.sessions en Cloud.
-- No alterar RLS ni políticas de Auth. El lector no recibe SELECT de Auth.
-- Se concede exclusivamente una respuesta booleana, en esquema no expuesto.
CREATE SCHEMA zx_fichaje_privado;
REVOKE ALL ON SCHEMA zx_fichaje_privado FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_fichaje_prueba;
CREATE FUNCTION zx_fichaje_privado.sesion_vigente(sesion uuid, propietario uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $zx$
 SELECT coalesce(auth.uid() = propietario AND EXISTS(
   SELECT 1 FROM auth.sessions s
   WHERE s.id=sesion AND s.user_id=propietario
     AND (s.not_after IS NULL OR s.not_after>pg_catalog.clock_timestamp())
 ), false);
$zx$;
REVOKE ALL ON FUNCTION zx_fichaje_privado.sesion_vigente(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.sesion_vigente(uuid,uuid) TO zx_fichaje_prueba;
