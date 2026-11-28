-- EXCLUSIVAMENTE SUPABASE LOCAL DE CI, datos inventados.
-- No ejecutar contra el proyecto remoto; no es una migración de Producción.
BEGIN;
CREATE ROLE zx_fichaje_prueba NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
-- PostgreSQL 17: el creador puede administrar el rol, pero necesita SET explícito.
-- Solo el administrador de la base desechable puede asumir el rol lector de prueba.
GRANT zx_fichaje_prueba TO postgres WITH SET TRUE;
CREATE TABLE public.usuarios(id uuid PRIMARY KEY,empresa_id text NOT NULL,activo boolean NOT NULL,estado text NOT NULL,rol text NOT NULL,permisos jsonb);
CREATE TABLE public.config_empresa(empresa_id text PRIMARY KEY,modulos jsonb NOT NULL);
CREATE TABLE public.jornadas(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,estado text NOT NULL);
CREATE TABLE public.fichajes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,jornada_id bigint NOT NULL,tipo text NOT NULL);
CREATE TABLE public.horas_extra_pro(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text NOT NULL,jornada_id text NOT NULL);
CREATE TABLE public.agenda_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text,origen_id text);
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jornadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horas_extra_pro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenda_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usuarios,public.config_empresa,public.jornadas,public.fichajes,public.horas_extra_pro,public.agenda_eventos FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA public,auth TO zx_fichaje_prueba;
GRANT SELECT(id,empresa_id,activo,estado,rol,permisos) ON public.usuarios TO zx_fichaje_prueba;
GRANT SELECT(empresa_id,modulos) ON public.config_empresa TO zx_fichaje_prueba;
GRANT SELECT(id,user_id,not_after) ON auth.sessions TO zx_fichaje_prueba;
CREATE POLICY zx_lectura_usuarios_prueba ON public.usuarios FOR SELECT TO zx_fichaje_prueba USING (true);
CREATE POLICY zx_lectura_config_prueba ON public.config_empresa FOR SELECT TO zx_fichaje_prueba USING (true);
INSERT INTO public.config_empresa VALUES ('empresa-ficticia','{"fichaje":true}'),('otra-ficticia','{"fichaje":true}');
INSERT INTO public.usuarios VALUES
 ('00000000-0000-4000-8000-000000000001','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}'),
 ('00000000-0000-4000-8000-000000000002','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":false}}'),
 ('00000000-0000-4000-8000-000000000003','otra-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}');
COMMIT;
NOTIFY pgrst,'reload schema';
