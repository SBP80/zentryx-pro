-- Solo PostgreSQL efímero. Datos y contraseña de fixture, nunca Supabase.
CREATE ROLE zx_fichaje_transporte_prueba LOGIN PASSWORD 'local_fixture_only' NOSUPERUSER NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
ALTER FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) OWNER TO zx_fichaje_escritura_prueba;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_fichaje_transporte_prueba;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_transporte_prueba;
DO $$BEGIN
 IF has_table_privilege('zx_fichaje_transporte_prueba','public.jornadas','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('zx_fichaje_transporte_prueba','public.fichajes','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('zx_fichaje_transporte_prueba','public.horas_extra_pro','SELECT,INSERT,UPDATE,DELETE') OR pg_has_role('zx_fichaje_transporte_prueba','zx_fichaje_escritura_prueba','MEMBER') THEN RAISE EXCEPTION 'fixture con permisos excesivos';END IF;
END$$;
