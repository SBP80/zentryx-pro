-- APLICADO 06/12/2026 exclusivamente proyecto vgjojudvojnhmnmmlhnz.
-- Constancia histórica. NO volver a ejecutar. NO aplicar en Producción.
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.config_empresa WHERE empresa_id='allcalor-pruebas')
 OR EXISTS(SELECT 1 FROM public.config_empresa WHERE empresa_id<>'allcalor-pruebas')
 OR to_regnamespace('zx_fichaje_retos_prueba') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='zx_fichaje_retos_prueba')
 THEN RAISE EXCEPTION 'ZX_ENTORNO_O_ESTADO_NO_VALIDO'; END IF;
END $guard$;
CREATE ROLE zx_fichaje_retos_prueba NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA zx_fichaje_retos_prueba;
REVOKE ALL ON SCHEMA zx_fichaje_retos_prueba FROM PUBLIC, anon, authenticated;
CREATE TABLE zx_fichaje_retos_prueba.retos(
 reto_id uuid PRIMARY KEY,
 propietario uuid NOT NULL,
 sesion_id uuid NOT NULL,
 vence_ms bigint NOT NULL CHECK(vence_ms>0),
 contenido jsonb NOT NULL CHECK(jsonb_typeof(contenido)='object' AND octet_length(contenido::text)<=8192)
);
REVOKE ALL ON zx_fichaje_retos_prueba.retos FROM PUBLIC, anon, authenticated;
ALTER TABLE zx_fichaje_retos_prueba.retos ENABLE ROW LEVEL SECURITY;
CREATE POLICY acceso_exclusivo_retos ON zx_fichaje_retos_prueba.retos FOR ALL TO zx_fichaje_retos_prueba USING (true) WITH CHECK (true);
GRANT USAGE ON SCHEMA zx_fichaje_retos_prueba TO zx_fichaje_retos_prueba;
GRANT SELECT,INSERT,DELETE ON zx_fichaje_retos_prueba.retos TO zx_fichaje_retos_prueba;
