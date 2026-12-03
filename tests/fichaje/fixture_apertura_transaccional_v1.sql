-- Solo CI PostgreSQL efímero. No ejecutar en Supabase.
DELETE FROM public.fichajes;
DELETE FROM public.jornadas;
ALTER TABLE public.jornadas ADD COLUMN created_at timestamptz,ADD COLUMN config_copiada_en timestamptz,ADD COLUMN config_dia_semana text,ADD COLUMN config_horas_semana numeric,ADD COLUMN config_hora_entrada time,ADD COLUMN config_hora_salida time,ADD COLUMN config_margen_entrada integer,ADD COLUMN config_margen_salida integer,ADD COLUMN config_descanso_max integer,ADD COLUMN config_comida_max integer,ADD COLUMN config_jornada_max_horas numeric,ADD COLUMN config_es_dia_laborable boolean,ADD COLUMN config_vacaciones_anuales integer,ADD COLUMN config_asuntos_propios_horas integer,ADD COLUMN config_precio_extra_nocturna numeric,ADD COLUMN config_pais text,ADD COLUMN config_comunidad text,ADD COLUMN config_provincia text,ADD COLUMN config_localidad text,ADD COLUMN config_convenio text;
CREATE TABLE public.usuarios(id uuid PRIMARY KEY,empresa_id text NOT NULL,usuario text,nombre text,activo boolean,estado text);
INSERT INTO public.usuarios VALUES('10000000-0000-4000-8000-000000000081','allcalor-pruebas','fixture','Fixture',true,'activo'),('10000000-0000-4000-8000-000000000082','allcalor-pruebas','fixture2','Fixture 2',true,'activo');
CREATE ROLE zx_fichaje_apertura_prueba NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA zx_identidad_privada TO zx_fichaje_apertura_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fichaje_apertura_prueba;
GRANT SELECT ON public.usuarios,public.jornadas,public.fichajes TO zx_fichaje_apertura_prueba;
GRANT INSERT ON public.jornadas,public.fichajes TO zx_fichaje_apertura_prueba;
GRANT USAGE ON SEQUENCE public.jornadas_id_seq,public.fichajes_id_seq TO zx_fichaje_apertura_prueba;
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY apertura_u ON public.usuarios FOR SELECT TO zx_fichaje_apertura_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY apertura_j_lect ON public.jornadas FOR SELECT TO zx_fichaje_apertura_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY apertura_f_lect ON public.fichajes FOR SELECT TO zx_fichaje_apertura_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY apertura_j ON public.jornadas FOR INSERT TO zx_fichaje_apertura_prueba WITH CHECK(empresa_id='allcalor-pruebas' AND estado='abierta' AND salida IS NULL);
CREATE POLICY apertura_f ON public.fichajes FOR INSERT TO zx_fichaje_apertura_prueba WITH CHECK(empresa_id='allcalor-pruebas' AND tipo='entrada');
