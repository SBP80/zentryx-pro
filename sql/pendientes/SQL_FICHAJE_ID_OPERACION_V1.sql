-- Zentryx PRO - CANDIDATO V1. NO EJECUTADO EN PRODUCCION.
-- Solo se prueba en PostgreSQL desechable. Revisar antes de cualquier instalación.
-- Conserva los bigint identity y el índice existente de jornada abierta.
-- Cada nuevo registro podrá recibir un UUID estable generado antes del primer envío.
BEGIN;
ALTER TABLE public.jornadas ADD COLUMN IF NOT EXISTS operacion_id uuid;
ALTER TABLE public.fichajes ADD COLUMN IF NOT EXISTS operacion_id uuid;
-- UNIQUE normal permite múltiples NULL históricos, y permite ON CONFLICT(operacion_id).
ALTER TABLE public.jornadas ADD CONSTRAINT jornadas_operacion_id_unica UNIQUE (operacion_id);
ALTER TABLE public.fichajes ADD CONSTRAINT fichajes_operacion_id_unica UNIQUE (operacion_id);
COMMIT;
