-- Base local desechable. UUID, sesiones, usuarios y movimientos ficticios.
CREATE ROLE postgres LOGIN BYPASSRLS;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE zx_fichaje_apertura_prueba NOLOGIN;
CREATE ROLE zx_fichaje_cierre_transaccional_prueba NOLOGIN;
CREATE ROLE zx_fichaje_escritura_prueba NOLOGIN;
CREATE ROLE zx_fichaje_transporte_prueba NOLOGIN;
GRANT CREATE ON DATABASE zx_historial_test TO postgres;
GRANT CREATE ON SCHEMA public TO postgres;
GRANT authenticated, anon, service_role, zx_fichaje_apertura_prueba TO postgres WITH SET TRUE, INHERIT FALSE;

SET ROLE postgres;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;
CREATE SCHEMA auth;
CREATE SCHEMA zx_identidad_privada;
CREATE SCHEMA zx_rls_privado;
CREATE SCHEMA zx_fichaje_retos_prueba;

CREATE TABLE auth.users (
  id uuid PRIMARY KEY, is_anonymous boolean NOT NULL DEFAULT false,
  email_confirmed_at timestamptz, banned_until timestamptz
);
CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users, not_after timestamptz);
CREATE TABLE public.config_empresa (empresa_id text PRIMARY KEY, modulos jsonb NOT NULL);
CREATE TABLE public.usuarios (
  id uuid PRIMARY KEY, empresa_id text NOT NULL, rol text NOT NULL, permisos jsonb,
  activo boolean NOT NULL, estado text NOT NULL
);
CREATE TABLE zx_identidad_privada.vinculos (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users, usuario_id uuid UNIQUE REFERENCES public.usuarios
);
CREATE TABLE zx_fichaje_retos_prueba.retos (id uuid PRIMARY KEY);
CREATE TABLE public.jornadas (
  id bigint PRIMARY KEY, usuario_id text NOT NULL, empresa_id text NOT NULL, operacion_id uuid,
  fecha date, entrada timestamptz, salida timestamptz, estado text NOT NULL,
  es_festivo boolean, tipo_ausencia text
);
CREATE TABLE public.fichajes (
  id bigint PRIMARY KEY, jornada_id bigint NOT NULL REFERENCES public.jornadas, usuario_id text NOT NULL,
  empresa_id text NOT NULL, operacion_id uuid, tipo text NOT NULL, created_at timestamptz, fecha timestamptz
);
ALTER TABLE public.config_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jornadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichajes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.jornadas, public.fichajes TO zx_fichaje_apertura_prueba;
CREATE POLICY lectura_apertura_jornadas ON public.jornadas FOR SELECT TO zx_fichaje_apertura_prueba USING (false);
CREATE POLICY lectura_apertura_fichajes ON public.fichajes FOR SELECT TO zx_fichaje_apertura_prueba USING (false);

-- PostgREST aporta los claims verificados. El fixture los simula solo en la base desechable.
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE
AS $jwt$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $jwt$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
AS $uid$ SELECT nullif(auth.jwt()->>'sub', '')::uuid $uid$;
REVOKE ALL ON SCHEMA auth, zx_identidad_privada, zx_rls_privado FROM PUBLIC;
GRANT USAGE ON SCHEMA zx_rls_privado TO authenticated, zx_fichaje_apertura_prueba;

-- Mismo contrato y guardas de sesión que el contexto instalado en Pruebas.
CREATE FUNCTION zx_identidad_privada.contexto_empresa(p_sesion uuid)
RETURNS TABLE(usuario_id uuid, empresa_id text, rol text, permisos jsonb, modulos jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $contexto$
 SELECT u.id,u.empresa_id,u.rol,u.permisos,c.modulos
 FROM zx_identidad_privada.vinculos v
 JOIN auth.sessions s ON s.user_id=v.auth_user_id AND s.id=p_sesion
 JOIN auth.users a ON a.id=v.auth_user_id
 JOIN public.usuarios u ON u.id=v.usuario_id
 JOIN public.config_empresa c ON c.empresa_id=u.empresa_id
 WHERE v.auth_user_id=auth.uid()
 AND (auth.jwt()->>'session_id')=p_sesion::text
 AND (auth.jwt()->>'role')='authenticated'
 AND coalesce(auth.jwt()->>'is_anonymous','false')='false'
 AND a.is_anonymous IS FALSE AND a.email_confirmed_at IS NOT NULL
 AND (a.banned_until IS NULL OR a.banned_until<=pg_catalog.clock_timestamp())
 AND (s.not_after IS NULL OR s.not_after>pg_catalog.clock_timestamp())
 AND u.activo IS TRUE AND pg_catalog.lower(u.estado)='activo'
 AND pg_catalog.btrim(u.empresa_id)<>'';
$contexto$;
REVOKE ALL ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) FROM PUBLIC;

INSERT INTO public.config_empresa VALUES ('allcalor-pruebas', '{"inicio":true,"fichaje":true,"horas_extra":true}');
INSERT INTO public.usuarios(id, empresa_id, rol, permisos, activo, estado)
SELECT ('10000000-0000-4000-8000-0000000000'||cuenta)::uuid, 'allcalor-pruebas',
  CASE cuenta WHEN 83 THEN 'desarrollador' WHEN 82 THEN 'operario' WHEN 86 THEN 'desconocido' ELSE 'usuario' END,
  CASE cuenta WHEN 84 THEN '{}'::jsonb WHEN 85 THEN '{"modulos":{"fichaje":"true"}}'::jsonb
    ELSE '{"modulos":{"fichaje":true}}'::jsonb END,
  cuenta <> 87, 'activo'
FROM generate_series(81, 87) cuenta;

INSERT INTO auth.users(id, email_confirmed_at)
SELECT ('20000000-0000-4000-8000-0000000000'||cuenta)::uuid, now() FROM generate_series(81, 87) cuenta;
INSERT INTO auth.sessions(id, user_id)
SELECT ('30000000-0000-4000-8000-0000000000'||right(id::text,2))::uuid, id FROM auth.users;
INSERT INTO zx_identidad_privada.vinculos
SELECT id, ('10000000-0000-4000-8000-0000000000'||right(id::text,2))::uuid FROM auth.users;

-- Incluye el mismo usuario en una empresa distinta para probar ambos filtros.
INSERT INTO public.jornadas(id, usuario_id, empresa_id, operacion_id, fecha, entrada, salida, estado, es_festivo)
SELECT cuenta, '10000000-0000-4000-8000-0000000000'||CASE cuenta WHEN 89 THEN 81 ELSE cuenta END,
  CASE cuenta WHEN 89 THEN 'otra-empresa-ficticia' ELSE 'allcalor-pruebas' END,
  ('40000000-0000-4000-8000-0000000000'||cuenta)::uuid,
  '2025-12-01', '2025-12-01 08:00:00.123456+00', '2025-12-01 16:00:00.654321+00', 'cerrada', false
FROM unnest(ARRAY[81,82,83,89]) cuenta;
INSERT INTO public.fichajes(id, jornada_id, usuario_id, empresa_id, operacion_id, tipo, created_at, fecha)
SELECT j.id*10+mov.numero, j.id, j.usuario_id, j.empresa_id,
  ('50000000-0000-4000-8000-000000000'||(j.id*10+mov.numero))::uuid, mov.tipo, mov.fecha, mov.fecha
FROM public.jornadas j CROSS JOIN LATERAL
  (VALUES (1, 'entrada', j.entrada), (2, 'salida', j.salida)) mov(numero,tipo,fecha);
