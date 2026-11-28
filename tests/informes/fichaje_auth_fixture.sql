-- EXCLUSIVAMENTE SUPABASE LOCAL DE CI, datos inventados.
-- No ejecutar contra el proyecto remoto; no es una migración de Producción.
BEGIN;
CREATE TABLE public.usuarios(id uuid PRIMARY KEY,empresa_id text NOT NULL,activo boolean NOT NULL,estado text NOT NULL,rol text NOT NULL,permisos jsonb);
CREATE TABLE public.config_empresa(empresa_id text PRIMARY KEY,modulos jsonb NOT NULL);
CREATE TABLE public.jornadas(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,estado text NOT NULL,fecha date,entrada timestamptz,segundos_objetivo integer,usuario text,nombre text,vehiculo_id uuid,vehiculo_matricula text);
CREATE TABLE public.fichajes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,jornada_id bigint NOT NULL,tipo text NOT NULL,created_at timestamptz,usuario text,nombre text,lat numeric,lng numeric,direccion text,dispositivo text,vehiculo_id uuid,vehiculo_matricula text,km_vehiculo numeric);
CREATE TABLE public.horas_extra_pro(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text NOT NULL,jornada_id text NOT NULL);
CREATE TABLE public.agenda_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text,origen_id text,origen text);
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jornadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horas_extra_pro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenda_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usuarios,public.config_empresa,public.jornadas,public.fichajes,public.horas_extra_pro,public.agenda_eventos FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA public TO zx_fichaje_prueba;
GRANT SELECT(id,empresa_id,activo,estado,rol,permisos) ON public.usuarios TO zx_fichaje_prueba;
GRANT SELECT(empresa_id,modulos) ON public.config_empresa TO zx_fichaje_prueba;
CREATE POLICY zx_lectura_usuarios_prueba ON public.usuarios FOR SELECT TO zx_fichaje_prueba USING (true);
CREATE POLICY zx_lectura_config_prueba ON public.config_empresa FOR SELECT TO zx_fichaje_prueba USING (true);
-- Solo rol NOLOGIN de servidor local; nunca permisos del navegador.
GRANT SELECT ON public.jornadas,public.fichajes,public.horas_extra_pro,public.agenda_eventos TO zx_fichaje_prueba;
CREATE POLICY zx_lectura_jornadas_prueba ON public.jornadas FOR SELECT TO zx_fichaje_prueba USING (true);
CREATE POLICY zx_lectura_fichajes_prueba ON public.fichajes FOR SELECT TO zx_fichaje_prueba USING (true);
CREATE POLICY zx_lectura_extra_prueba ON public.horas_extra_pro FOR SELECT TO zx_fichaje_prueba USING (true);
CREATE POLICY zx_lectura_agenda_prueba ON public.agenda_eventos FOR SELECT TO zx_fichaje_prueba USING (true);
-- Rol distinto, sin Auth ni UPDATE/DELETE y sin acceso directo desde navegador.
GRANT USAGE ON SCHEMA public TO zx_fichaje_escritura_prueba;
GRANT SELECT(id,empresa_id,activo,estado) ON public.usuarios TO zx_fichaje_escritura_prueba;
GRANT SELECT ON public.jornadas,public.fichajes,public.horas_extra_pro,public.agenda_eventos TO zx_fichaje_escritura_prueba;
GRANT INSERT ON public.fichajes TO zx_fichaje_escritura_prueba;
GRANT USAGE ON SEQUENCE public.fichajes_id_seq TO zx_fichaje_escritura_prueba;
CREATE POLICY zx_escritor_lectura_usuario ON public.usuarios FOR SELECT TO zx_fichaje_escritura_prueba USING (true);
CREATE POLICY zx_escritor_lectura_jornada ON public.jornadas FOR SELECT TO zx_fichaje_escritura_prueba USING (true);
CREATE POLICY zx_escritor_lectura_fichajes ON public.fichajes FOR SELECT TO zx_fichaje_escritura_prueba USING (true);
CREATE POLICY zx_escritor_lectura_extra ON public.horas_extra_pro FOR SELECT TO zx_fichaje_escritura_prueba USING (true);
CREATE POLICY zx_escritor_lectura_agenda ON public.agenda_eventos FOR SELECT TO zx_fichaje_escritura_prueba USING (true);
CREATE POLICY zx_escritor_insertar_fichaje ON public.fichajes FOR INSERT TO zx_fichaje_escritura_prueba WITH CHECK (true);
INSERT INTO public.config_empresa VALUES ('empresa-ficticia','{"fichaje":true}'),('otra-ficticia','{"fichaje":true}');
INSERT INTO public.usuarios VALUES
 ('00000000-0000-4000-8000-000000000001','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}'),
 ('00000000-0000-4000-8000-000000000002','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":false}}'),
 ('00000000-0000-4000-8000-000000000003','otra-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}');
COMMIT;
NOTIFY pgrst,'reload schema';
