-- Protección temporal del piloto de cuatro jornadas, solo Pruebas.
-- No usar en Producción ni extender a días que puedan tener varias jornadas.
CREATE UNIQUE INDEX zx_piloto_jornada_unica_v1 ON public.jornadas(empresa_id,usuario_id,fecha)
 WHERE empresa_id='allcalor-pruebas' AND fecha BETWEEN date '2026-11-30' AND date '2026-12-03';
CREATE UNIQUE INDEX zx_piloto_fichaje_unico_v1 ON public.fichajes(empresa_id,usuario_id,jornada_id,tipo)
 WHERE empresa_id='allcalor-pruebas' AND created_at>=timestamptz '2026-11-29 23:00:00+00' AND created_at<timestamptz '2026-12-03 23:00:00+00' AND tipo IN ('entrada','salida');
CREATE UNIQUE INDEX zx_piloto_extra_unica_v1 ON public.horas_extra_pro(empresa_id,usuario_id,jornada_id_num,tipo)
 WHERE empresa_id='allcalor-pruebas' AND fecha BETWEEN date '2026-11-30' AND date '2026-12-03';