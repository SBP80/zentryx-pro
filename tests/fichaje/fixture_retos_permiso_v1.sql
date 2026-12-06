-- Exclusivamente PostgreSQL efímero de CI. No ejecutar en Supabase.
CREATE ROLE zx_fichaje_retos_prueba LOGIN PASSWORD 'local_fixture_only' NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA zx_fichaje_retos_prueba;
REVOKE ALL ON SCHEMA zx_fichaje_retos_prueba FROM PUBLIC;
CREATE TABLE zx_fichaje_retos_prueba.retos(reto_id uuid PRIMARY KEY,propietario uuid NOT NULL,sesion_id uuid NOT NULL,vence_ms bigint NOT NULL,contenido jsonb NOT NULL);
REVOKE ALL ON zx_fichaje_retos_prueba.retos FROM PUBLIC;
GRANT USAGE ON SCHEMA zx_fichaje_retos_prueba TO zx_fichaje_retos_prueba;
GRANT SELECT,INSERT,DELETE ON zx_fichaje_retos_prueba.retos TO zx_fichaje_retos_prueba;
