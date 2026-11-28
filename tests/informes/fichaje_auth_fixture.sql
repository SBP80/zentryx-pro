-- EXCLUSIVAMENTE SUPABASE LOCAL DE CI, datos inventados.
-- No ejecutar contra el proyecto remoto; no es una migración de Producción.
BEGIN;
CREATE TABLE public.usuarios(id uuid PRIMARY KEY,empresa_id text NOT NULL,activo boolean NOT NULL,estado text NOT NULL,rol text NOT NULL,permisos jsonb);
CREATE TABLE public.config_empresa(empresa_id text PRIMARY KEY,modulos jsonb NOT NULL);
CREATE TABLE public.jornadas(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,estado text NOT NULL,fecha date,entrada timestamptz,segundos_objetivo integer,usuario text,nombre text,vehiculo_id uuid,vehiculo_matricula text,salida timestamptz,segundos_trabajados integer,segundos_descanso integer,segundos_comida integer,segundos_extra integer,segundos_faltantes integer,minutos_trabajados integer,minutos_descanso integer,minutos_comida integer,minutos_objetivo integer,minutos_extra integer,minutos_faltantes integer,horas_extra integer,km_entrada numeric,km_salida numeric,config_precio_extra numeric,config_precio_extra_festiva numeric,es_festivo boolean,tipo_festivo text,observacion_laboral text);
CREATE TABLE public.fichajes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,jornada_id bigint NOT NULL,tipo text NOT NULL,created_at timestamptz,usuario text,nombre text,lat numeric,lng numeric,direccion text,dispositivo text,vehiculo_id uuid,vehiculo_matricula text,km_vehiculo numeric);
CREATE TABLE public.horas_extra_pro(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text NOT NULL,jornada_id text NOT NULL,usuario text,nombre text,fecha date,tipo text,minutos integer,horas_decimal numeric,precio_hora numeric,importe numeric,estado text,observacion text);
CREATE TABLE public.agenda_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text,origen_id text,origen text,tipo text,titulo text,descripcion text,fecha_inicio date,fecha_fin date,hora_inicio time,hora_fin time,usuario text,estado text);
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
-- Rol de cierre de CI: sin permiso de escribir fichajes ni datos de identidad.
GRANT USAGE ON SCHEMA public TO zx_fichaje_cierre_prueba;
GRANT SELECT(id,empresa_id,activo,estado) ON public.usuarios TO zx_fichaje_cierre_prueba;
GRANT SELECT ON public.jornadas,public.fichajes,public.horas_extra_pro,public.agenda_eventos TO zx_fichaje_cierre_prueba;
GRANT UPDATE(salida,estado,segundos_trabajados,segundos_descanso,segundos_comida,segundos_objetivo,segundos_extra,segundos_faltantes,minutos_trabajados,minutos_descanso,minutos_comida,minutos_objetivo,minutos_extra,minutos_faltantes,horas_extra,vehiculo_id,vehiculo_matricula,km_entrada,km_salida) ON public.jornadas TO zx_fichaje_cierre_prueba;
GRANT INSERT,DELETE ON public.horas_extra_pro TO zx_fichaje_cierre_prueba;
GRANT UPDATE(minutos,horas_decimal,precio_hora,importe,tipo,observacion) ON public.horas_extra_pro TO zx_fichaje_cierre_prueba;
GRANT INSERT ON public.agenda_eventos TO zx_fichaje_cierre_prueba;
CREATE POLICY zx_cierre_usuarios_prueba ON public.usuarios FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_jornadas_prueba ON public.jornadas FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_fichajes_prueba ON public.fichajes FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_extra_prueba ON public.horas_extra_pro FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_agenda_prueba ON public.agenda_eventos FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_jornadas_update_prueba ON public.jornadas FOR UPDATE TO zx_fichaje_cierre_prueba USING (true) WITH CHECK (true);
CREATE POLICY zx_cierre_extra_insert_prueba ON public.horas_extra_pro FOR INSERT TO zx_fichaje_cierre_prueba WITH CHECK (true);
CREATE POLICY zx_cierre_extra_update_prueba ON public.horas_extra_pro FOR UPDATE TO zx_fichaje_cierre_prueba USING (estado NOT IN ('pagada','cobrada','cobrada_trabajador')) WITH CHECK (estado NOT IN ('pagada','cobrada','cobrada_trabajador'));
CREATE POLICY zx_cierre_extra_delete_prueba ON public.horas_extra_pro FOR DELETE TO zx_fichaje_cierre_prueba USING (estado NOT IN ('pagada','cobrada','cobrada_trabajador'));
CREATE POLICY zx_cierre_agenda_insert_prueba ON public.agenda_eventos FOR INSERT TO zx_fichaje_cierre_prueba WITH CHECK (origen='fichaje_extra');
INSERT INTO public.config_empresa VALUES ('empresa-ficticia','{"fichaje":true}'),('otra-ficticia','{"fichaje":true}');
INSERT INTO public.usuarios VALUES
 ('00000000-0000-4000-8000-000000000001','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}'),
 ('00000000-0000-4000-8000-000000000002','empresa-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":false}}'),
 ('00000000-0000-4000-8000-000000000003','otra-ficticia',true,'Activo','Usuario','{"modulos":{"fichaje":true}}');
COMMIT;
NOTIFY pgrst,'reload schema';
