\set ON_ERROR_STOP on
-- Base aislada; no conectar a Supabase ni usar datos reales.
CREATE TABLE public.jornadas (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 usuario_id text, fecha date, entrada timestamptz, estado text DEFAULT 'abierta',
 created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX jornadas_usuario_fecha_abierta_unica ON public.jornadas (usuario_id,fecha) WHERE estado='abierta';
CREATE TABLE public.fichajes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 usuario_id text, jornada_id bigint, tipo text, created_at timestamptz DEFAULT now()
);
INSERT INTO public.jornadas(usuario_id,fecha,estado) VALUES ('ficticio','2026-11-26','cerrada'),('ficticio','2026-11-27','cerrada');
INSERT INTO public.fichajes(usuario_id,jornada_id,tipo) VALUES ('ficticio',1,'entrada'),('ficticio',2,'entrada');
\ir ../../sql/pendientes/SQL_FICHAJE_ID_OPERACION_V1.sql
DO $test$
DECLARE j bigint; f bigint; n bigint;
 k_j uuid := '00000000-0000-4000-8000-000000000001';
 k_f uuid := '00000000-0000-4000-8000-000000000002';
 k_p uuid := '00000000-0000-4000-8000-000000000003';
BEGIN
 IF (SELECT count(*) FROM public.jornadas WHERE operacion_id IS NULL)<>2 OR (SELECT count(*) FROM public.fichajes WHERE operacion_id IS NULL)<>2 THEN RAISE EXCEPTION 'No conserva registros anteriores'; END IF;
 INSERT INTO public.jornadas(usuario_id,fecha,entrada,operacion_id) VALUES ('ficticio','2026-11-28','2026-11-28T07:00:00Z',k_j) RETURNING id INTO j;
 -- Un reintento no modifica ni sustituye el registro original.
 INSERT INTO public.jornadas(usuario_id,fecha,entrada,operacion_id) VALUES ('ficticio','2026-11-28','2026-11-28T07:00:00Z',k_j) ON CONFLICT(operacion_id) DO NOTHING;
 IF (SELECT count(*) FROM public.jornadas WHERE operacion_id=k_j)<>1 OR (SELECT id FROM public.jornadas WHERE operacion_id=k_j)<>j THEN RAISE EXCEPTION 'Jornada duplicada'; END IF;
 BEGIN
  INSERT INTO public.jornadas(usuario_id,fecha,operacion_id) VALUES ('ficticio','2026-11-28',k_p);
  RAISE EXCEPTION 'Se perdió la protección de jornada abierta';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 INSERT INTO public.fichajes(usuario_id,jornada_id,tipo,created_at,operacion_id) VALUES ('ficticio',j,'entrada','2026-11-28T07:00:00Z',k_f) RETURNING id INTO f;
 INSERT INTO public.fichajes(usuario_id,jornada_id,tipo,created_at,operacion_id) VALUES ('ficticio',j,'entrada','2026-11-28T07:00:00Z',k_f) ON CONFLICT(operacion_id) DO NOTHING;
 IF (SELECT count(*) FROM public.fichajes WHERE operacion_id=k_f)<>1 OR (SELECT id FROM public.fichajes WHERE operacion_id=k_f)<>f THEN RAISE EXCEPTION 'Fichaje duplicado'; END IF;
 IF (SELECT created_at FROM public.fichajes WHERE id=f)<>'2026-11-28T07:00:00Z'::timestamptz THEN RAISE EXCEPTION 'Fecha original modificada'; END IF;
 INSERT INTO public.fichajes(usuario_id,jornada_id,tipo,created_at,operacion_id) VALUES ('ficticio',j,'inicio_comida','2026-11-28T13:00:00Z',k_p);
 IF (SELECT count(*) FROM public.fichajes WHERE jornada_id=j)<>2 THEN RAISE EXCEPTION 'Operación distinta no conservada'; END IF;
 INSERT INTO public.fichajes(usuario_id,jornada_id,tipo) VALUES ('ficticio',j,'fin_comida'),('ficticio',j,'salida');
 IF (SELECT count(*) FROM public.fichajes WHERE operacion_id IS NULL)<>4 THEN RAISE EXCEPTION 'Compatibilidad anterior rota'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='fichajes' AND column_name='id' AND identity_generation='ALWAYS') THEN RAISE EXCEPTION 'Identidad original modificada'; END IF;
 RAISE NOTICE 'OK: registros antiguos, reintentos, jornada abierta única, fecha original y compatibilidad';
END $test$;
