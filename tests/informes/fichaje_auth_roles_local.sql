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
-- Los roles se crean sin ningún acceso directo al esquema Auth.
COMMIT;
