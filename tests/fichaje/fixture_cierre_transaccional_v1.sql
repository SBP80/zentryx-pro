-- Ampliación del fixture de pausas: solo PostgreSQL efímero de CI.
CREATE ROLE zx_fichaje_cierre_transaccional_prueba NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS;
ALTER TABLE public.jornadas ADD COLUMN tipo_festivo text,ADD COLUMN solicitud_id uuid,ADD COLUMN minutos_justificados integer DEFAULT 0,ADD COLUMN es_festivo boolean DEFAULT false,ADD COLUMN config_minutos_dia integer DEFAULT 1,ADD COLUMN config_precio_extra numeric DEFAULT 15,ADD COLUMN config_precio_extra_festiva numeric DEFAULT 20,
 ADD COLUMN segundos_objetivo integer DEFAULT 60,ADD COLUMN segundos_trabajados integer DEFAULT 0,ADD COLUMN segundos_descanso integer DEFAULT 0,ADD COLUMN segundos_comida integer DEFAULT 0,ADD COLUMN segundos_extra integer DEFAULT 0,ADD COLUMN segundos_faltantes integer DEFAULT 60,
 ADD COLUMN minutos_objetivo integer DEFAULT 1,ADD COLUMN minutos_trabajados integer DEFAULT 0,ADD COLUMN minutos_descanso integer DEFAULT 0,ADD COLUMN minutos_comida integer DEFAULT 0,ADD COLUMN minutos_extra integer DEFAULT 0,ADD COLUMN minutos_faltantes integer DEFAULT 1,ADD COLUMN horas_extra integer DEFAULT 0;
CREATE TABLE public.horas_extra_pro(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario_id text NOT NULL,empresa_id text NOT NULL,jornada_id text NOT NULL,jornada_id_num bigint GENERATED ALWAYS AS (jornada_id::bigint) STORED,fecha date,tipo text,minutos integer,horas_decimal numeric,precio_hora numeric,importe numeric,estado text,usuario text,nombre text,UNIQUE(jornada_id_num,tipo),FOREIGN KEY(jornada_id_num,empresa_id,usuario_id) REFERENCES public.jornadas(id,empresa_id,usuario_id));
-- Contexto ficticio a partir de claims fijados por el transporte de ensayo.
CREATE OR REPLACE FUNCTION zx_identidad_privada.contexto_empresa(p_sesion uuid) RETURNS TABLE(usuario_id uuid,empresa_id text,rol text,modulos jsonb) LANGUAGE sql STABLE AS $$
 SELECT CASE p_sesion WHEN '10000000-0000-4000-8000-000000000091' THEN '10000000-0000-4000-8000-000000000081'::uuid ELSE '10000000-0000-4000-8000-000000000082'::uuid END,'allcalor-pruebas'::text,'desarrollador'::text,'{"inicio":true,"fichaje":true,"horas_extra":true}'::jsonb
 WHERE p_sesion::text=(current_setting('request.jwt.claims',true)::jsonb->>'session_id') AND p_sesion IN ('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000092');
$$;
GRANT USAGE ON SCHEMA zx_identidad_privada TO zx_fichaje_cierre_transaccional_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fichaje_cierre_transaccional_prueba;
GRANT SELECT ON public.jornadas,public.fichajes,public.horas_extra_pro TO zx_fichaje_cierre_transaccional_prueba;
GRANT UPDATE(estado,salida,segundos_objetivo,segundos_trabajados,segundos_descanso,segundos_comida,segundos_extra,segundos_faltantes,minutos_objetivo,minutos_trabajados,minutos_descanso,minutos_comida,minutos_extra,minutos_faltantes,horas_extra) ON public.jornadas TO zx_fichaje_cierre_transaccional_prueba;
-- Permiso necesario para el ensayo, AUSENTE en el rol real. No copiar a Supabase.
GRANT INSERT ON public.fichajes,public.horas_extra_pro TO zx_fichaje_cierre_transaccional_prueba;
GRANT USAGE ON SEQUENCE public.fichajes_id_seq TO zx_fichaje_cierre_transaccional_prueba;
ALTER TABLE public.horas_extra_pro ENABLE ROW LEVEL SECURITY;
CREATE POLICY cierre_lectura_j ON public.jornadas FOR SELECT TO zx_fichaje_cierre_transaccional_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY cierre_update_j ON public.jornadas FOR UPDATE TO zx_fichaje_cierre_transaccional_prueba USING(empresa_id='allcalor-pruebas') WITH CHECK(empresa_id='allcalor-pruebas');
CREATE POLICY cierre_lectura_f ON public.fichajes FOR SELECT TO zx_fichaje_cierre_transaccional_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY cierre_insert_f ON public.fichajes FOR INSERT TO zx_fichaje_cierre_transaccional_prueba WITH CHECK(empresa_id='allcalor-pruebas');
CREATE POLICY cierre_lectura_e ON public.horas_extra_pro FOR SELECT TO zx_fichaje_cierre_transaccional_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY cierre_insert_e ON public.horas_extra_pro FOR INSERT TO zx_fichaje_cierre_transaccional_prueba WITH CHECK(empresa_id='allcalor-pruebas');
-- Una pausa de 15 segundos en cada jornada ficticia. Fechas relativas al inicio del día.
INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre)
SELECT j.usuario_id,j.empresa_id,j.id,e.tipo,j.entrada+e.delta,j.entrada+e.delta,e.op,j.usuario,j.nombre
FROM public.jornadas j CROSS JOIN LATERAL (VALUES
 ('inicio_descanso',interval '30 seconds',CASE WHEN j.id=1 THEN '10000000-0000-4000-8000-000000000003'::uuid ELSE '10000000-0000-4000-8000-000000000013'::uuid END),
 ('fin_descanso',interval '45 seconds',CASE WHEN j.id=1 THEN '10000000-0000-4000-8000-000000000004'::uuid ELSE '10000000-0000-4000-8000-000000000014'::uuid END)
) e(tipo,delta,op);
