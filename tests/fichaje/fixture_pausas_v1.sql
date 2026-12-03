-- Base efímera de CI. Todos los identificadores y datos son ficticios.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE zx_fichaje_escritura_prueba NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA zx_fichaje_privado;
CREATE SCHEMA zx_identidad_privada;
CREATE TABLE public.jornadas(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,empresa_id text NOT NULL,usuario text,nombre text,estado text NOT NULL,fecha date,entrada timestamptz,salida timestamptz,operacion_id uuid UNIQUE,config_origen text,tipo_ausencia text,UNIQUE(id,empresa_id,usuario_id));
CREATE TABLE public.fichajes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,usuario_id text NOT NULL,empresa_id text NOT NULL,jornada_id bigint NOT NULL,tipo text NOT NULL,created_at timestamptz,fecha timestamptz,operacion_id uuid UNIQUE,usuario text,nombre text,FOREIGN KEY(jornada_id,empresa_id,usuario_id) REFERENCES public.jornadas(id,empresa_id,usuario_id));
-- Contexto simulado; no representa la autenticación real de Supabase.
CREATE FUNCTION zx_identidad_privada.contexto_empresa(p_sesion uuid) RETURNS TABLE(usuario_id uuid,empresa_id text,rol text,modulos jsonb) LANGUAGE sql STABLE AS $$
 SELECT CASE p_sesion WHEN '10000000-0000-4000-8000-000000000091' THEN '10000000-0000-4000-8000-000000000081'::uuid ELSE '10000000-0000-4000-8000-000000000082'::uuid END,'allcalor-pruebas'::text,'desarrollador'::text,'{"inicio":true,"fichaje":true}'::jsonb
 WHERE p_sesion::text=current_setting('zx_fixture.sesion',true) AND p_sesion IN ('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000092');
$$;
REVOKE ALL ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA zx_fichaje_privado,zx_identidad_privada TO zx_fichaje_escritura_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fichaje_escritura_prueba;
GRANT SELECT ON public.jornadas,public.fichajes TO zx_fichaje_escritura_prueba;
GRANT INSERT ON public.fichajes TO zx_fichaje_escritura_prueba;
GRANT USAGE ON SEQUENCE public.fichajes_id_seq TO zx_fichaje_escritura_prueba;
ALTER TABLE public.jornadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichajes ENABLE ROW LEVEL SECURITY;
CREATE POLICY lectura_jornadas ON public.jornadas FOR SELECT TO zx_fichaje_escritura_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY lectura_fichajes ON public.fichajes FOR SELECT TO zx_fichaje_escritura_prueba USING(empresa_id='allcalor-pruebas');
CREATE POLICY escritura_fichajes ON public.fichajes FOR INSERT TO zx_fichaje_escritura_prueba WITH CHECK(empresa_id='allcalor-pruebas');
INSERT INTO public.jornadas(usuario_id,empresa_id,usuario,nombre,estado,fecha,entrada,operacion_id,config_origen)
VALUES('10000000-0000-4000-8000-000000000081','allcalor-pruebas','fixture','Fixture','abierta',(now() AT TIME ZONE 'Europe/Madrid')::date,((now() AT TIME ZONE 'Europe/Madrid')::date::timestamp AT TIME ZONE 'Europe/Madrid'),'10000000-0000-4000-8000-000000000001','snapshot_jornada_v1'),
('10000000-0000-4000-8000-000000000082','allcalor-pruebas','fixture2','Fixture 2','abierta',(now() AT TIME ZONE 'Europe/Madrid')::date,((now() AT TIME ZONE 'Europe/Madrid')::date::timestamp AT TIME ZONE 'Europe/Madrid'),'10000000-0000-4000-8000-000000000011','snapshot_jornada_v1');
INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre)
SELECT usuario_id,empresa_id,id,'entrada',entrada,entrada,CASE WHEN id=1 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000012'::uuid END,usuario,nombre FROM public.jornadas;
