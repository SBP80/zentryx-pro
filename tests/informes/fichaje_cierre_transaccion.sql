\set ON_ERROR_STOP on
-- V1001. PRUEBA EXCLUSIVA. Todas las tablas y la función son temporales.
-- Reproduce las columnas y restricciones relevantes verificadas en Producción.
-- No instala funciones, permisos ni tablas permanentes. No prueba autenticación.
\ir fichaje_cierre_fixture.sql
DO $test$
DECLARE
 j bigint; k uuid:=gen_random_uuid(); ops uuid[]; h uuid; a uuid; antes jsonb;
BEGIN
 INSERT INTO pg_temp.zx_jornadas(operacion_id,usuario_id,usuario,fecha,entrada,estado,segundos_objetivo,config_precio_extra,es_festivo)
 VALUES(k,'ficticio','ficticio','2026-11-28','2026-11-28T07:00:00Z','abierta',27000,18,false) RETURNING id INTO j;
 INSERT INTO pg_temp.zx_fichajes(operacion_id,jornada_id,usuario_id,tipo,created_at)
 SELECT gen_random_uuid(),j,'ficticio',tipo,fecha::timestamptz FROM (VALUES
 ('entrada','2026-11-28T07:00:00Z'),('inicio_descanso','2026-11-28T09:00:00Z'),('fin_descanso','2026-11-28T09:15:00Z'),
 ('inicio_comida','2026-11-28T13:00:00Z'),('fin_comida','2026-11-28T14:00:00Z'),('salida','2026-11-28T16:15:00Z')) x(tipo,fecha);
 SELECT array_agg(operacion_id ORDER BY created_at,id) INTO ops FROM pg_temp.zx_fichajes WHERE jornada_id=j;
 -- Fallo forzado de Agenda después de actualizar jornada y crear extra.
 ALTER TABLE pg_temp.zx_agenda ADD CONSTRAINT zx_prueba_fallo CHECK(usuario_id<>'ficticio');
 BEGIN
  PERFORM pg_temp.zx_cierre_prueba(k,'ficticio',ops,'Europe/Madrid');
  RAISE EXCEPTION 'No se produjo el fallo esperado';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 IF (SELECT estado FROM pg_temp.zx_jornadas WHERE id=j)<>'abierta' OR EXISTS(SELECT 1 FROM pg_temp.zx_horas_extra) OR EXISTS(SELECT 1 FROM pg_temp.zx_agenda) THEN RAISE EXCEPTION 'No se revirtió la transacción'; END IF;
 ALTER TABLE pg_temp.zx_agenda DROP CONSTRAINT zx_prueba_fallo;
 BEGIN
  PERFORM pg_temp.zx_cierre_prueba(k,'otro',ops,'Europe/Madrid');
  RAISE EXCEPTION 'No se rechazó el usuario distinto';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ZX_IDENTIDAD' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM pg_temp.zx_cierre_prueba(k,'ficticio',ops[1:5],'Europe/Madrid');
  RAISE EXCEPTION 'No se rechazaron movimientos incompletos';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ZX_MOVIMIENTOS' THEN RAISE; END IF;
 END;
 PERFORM pg_temp.zx_cierre_prueba(k,'ficticio',ops,'Europe/Madrid');
 IF NOT EXISTS(SELECT 1 FROM pg_temp.zx_jornadas WHERE id=j AND estado='cerrada' AND segundos_trabajados=28800 AND segundos_descanso=900 AND segundos_comida=3600 AND minutos_extra=30) THEN RAISE EXCEPTION 'Resumen incorrecto'; END IF;
 SELECT id INTO h FROM pg_temp.zx_horas_extra WHERE jornada_id=j::text AND importe=9 AND estado='pendiente';
 SELECT id INTO a FROM pg_temp.zx_agenda WHERE origen_id=j::text AND hora_inicio='08:00:00' AND hora_fin='17:15:00' AND fecha_inicio='2026-11-28';
 IF h IS NULL OR a IS NULL THEN RAISE EXCEPTION 'Extra o Agenda incorrectas'; END IF;
 PERFORM pg_temp.zx_cierre_prueba(k,'ficticio',ops,'Europe/Madrid');
 IF (SELECT count(*) FROM pg_temp.zx_horas_extra)<>1 OR (SELECT count(*) FROM pg_temp.zx_agenda)<>1 OR NOT EXISTS(SELECT 1 FROM pg_temp.zx_horas_extra WHERE id=h) OR NOT EXISTS(SELECT 1 FROM pg_temp.zx_agenda WHERE id=a) THEN RAISE EXCEPTION 'Reintento duplicado'; END IF;
 UPDATE pg_temp.zx_horas_extra SET estado='pagada',importe=123 WHERE id=h;
 SELECT to_jsonb(x) INTO antes FROM pg_temp.zx_horas_extra x WHERE id=h;
 PERFORM pg_temp.zx_cierre_prueba(k,'ficticio',ops,'Europe/Madrid');
 IF (SELECT to_jsonb(x) FROM pg_temp.zx_horas_extra x WHERE id=h) IS DISTINCT FROM antes THEN RAISE EXCEPTION 'Registro pagado alterado'; END IF;
 RAISE NOTICE 'OK: cierre atómico, rollback de Agenda, identidad ficticia, movimientos completos, reintento sin duplicados y extra pagada conservada';
END $test$;
