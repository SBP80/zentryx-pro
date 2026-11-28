-- SOLO CONTENEDOR DESECHABLE ZX-FICHAJE-AUTH-CI.
-- El propietario de Auth concede exclusivamente lectura de tres columnas.
-- No usar en Supabase Cloud; no es una migración.
BEGIN;
DO $prueba$
BEGIN
 IF current_user<>'supabase_admin' OR current_database()<>'postgres' THEN RAISE EXCEPTION 'Administrador local de prueba incorrecto'; END IF;
END $prueba$;
CREATE ROLE zx_fichaje_prueba NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
GRANT zx_fichaje_prueba TO postgres WITH SET TRUE;
CREATE ROLE zx_fichaje_escritura_prueba NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
GRANT zx_fichaje_escritura_prueba TO postgres WITH SET TRUE;
CREATE ROLE zx_fichaje_cierre_prueba NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
GRANT zx_fichaje_cierre_prueba TO postgres WITH SET TRUE;
GRANT USAGE ON SCHEMA auth TO zx_fichaje_prueba;
GRANT SELECT(id,user_id,not_after) ON auth.sessions TO zx_fichaje_prueba;
-- En Auth local también se aplica RLS. El permiso de columnas no hace visibles
-- las filas por sí solo. Solo para el rol NOLOGIN de CI, nunca anon/authenticated.
CREATE POLICY zx_sesiones_lectura_prueba ON auth.sessions
 FOR SELECT TO zx_fichaje_prueba USING (true);

DO $prueba$
BEGIN
 IF NOT has_schema_privilege('zx_fichaje_prueba','auth','USAGE') OR NOT has_column_privilege('zx_fichaje_prueba','auth.sessions','id','SELECT') OR NOT has_column_privilege('zx_fichaje_prueba','auth.sessions','user_id','SELECT') OR NOT has_column_privilege('zx_fichaje_prueba','auth.sessions','not_after','SELECT') OR has_table_privilege('zx_fichaje_prueba','auth.sessions','INSERT,UPDATE,DELETE') OR has_table_privilege('zx_fichaje_prueba','auth.users','SELECT') THEN
  RAISE EXCEPTION 'Permisos locales de lectura incorrectos';
 END IF;
END $prueba$;
COMMIT;
