\set ON_ERROR_STOP on
-- V1001. PRUEBA EXCLUSIVA. Todas las tablas y la función son temporales.
-- Reproduce las columnas y restricciones relevantes verificadas en Producción.
-- No instala funciones, permisos ni tablas permanentes. No prueba autenticación.
CREATE TEMP TABLE zx_jornadas (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, operacion_id uuid UNIQUE,
 usuario_id text, usuario text, nombre text, fecha date, entrada timestamptz, salida timestamptz,
 estado text, segundos_objetivo integer, config_precio_extra numeric, config_precio_extra_festiva numeric,
 es_festivo boolean, tipo_festivo text, observacion_laboral text,
 segundos_trabajados integer, segundos_descanso integer, segundos_comida integer,
 segundos_extra integer, segundos_faltantes integer, minutos_trabajados integer,
 minutos_descanso integer, minutos_comida integer, minutos_objetivo integer,
 minutos_extra integer, minutos_faltantes integer, horas_extra integer
);
CREATE TEMP TABLE zx_fichajes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, operacion_id uuid UNIQUE,
 jornada_id bigint, usuario_id text, tipo text, created_at timestamptz
);
CREATE TEMP TABLE zx_horas_extra (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), jornada_id text UNIQUE,
 usuario_id text NOT NULL, usuario text, nombre text, fecha date NOT NULL,
 tipo text, minutos integer, horas_decimal numeric, precio_hora numeric,
 importe numeric, estado text CHECK(estado IN ('pendiente','validada_usuario','validada_admin','pagada','cobrada','rechazada')),
 observacion text, updated_at timestamptz DEFAULT now()
);
CREATE TEMP TABLE zx_agenda (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), titulo text NOT NULL,
 tipo text NOT NULL, descripcion text, fecha_inicio date NOT NULL, fecha_fin date,
 hora_inicio time, hora_fin time, usuario_id text, usuario text,
 origen text, origen_id text, estado text
);
-- Motor temporal del experimento: calcula desde los fichajes persistidos.
-- El parámetro usuario es exclusivamente una identidad ficticia de prueba.
CREATE FUNCTION pg_temp.zx_cierre_prueba(p_jornada uuid,p_usuario text,p_ops uuid[],p_zona text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
 j pg_temp.zx_jornadas%ROWTYPE; e pg_temp.zx_fichajes%ROWTYPE; h pg_temp.zx_horas_extra%ROWTYPE;
 ops uuid[]; estado text:='fuera'; anterior timestamptz; t integer;
 trabajo integer:=0; descanso integer:=0; comida integer:=0;
 extra integer; faltante integer; m integer; precio numeric; existe_extra boolean;
 inicio_local timestamp; fin_local timestamp; n_agenda integer;
BEGIN
 SELECT * INTO j FROM pg_temp.zx_jornadas WHERE operacion_id=p_jornada AND usuario_id=p_usuario FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ZX_IDENTIDAD'; END IF;
 IF j.estado NOT IN ('abierta','cerrada') OR j.segundos_objetivo IS NULL OR j.segundos_objetivo<0 OR
    ((j.es_festivo OR j.tipo_festivo IS NOT NULL) AND j.segundos_objetivo<>0) THEN RAISE EXCEPTION 'ZX_OBJETIVO'; END IF;
 IF p_zona IS NULL OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_zona) THEN RAISE EXCEPTION 'ZX_ZONA'; END IF;
 SELECT array_agg(operacion_id ORDER BY created_at,id) INTO ops FROM pg_temp.zx_fichajes WHERE jornada_id=j.id;
 IF ops IS NULL OR ops IS DISTINCT FROM p_ops OR cardinality(ops)<2 OR array_position(ops,NULL) IS NOT NULL THEN RAISE EXCEPTION 'ZX_MOVIMIENTOS'; END IF;
 FOR e IN SELECT * FROM pg_temp.zx_fichajes WHERE jornada_id=j.id ORDER BY created_at,id LOOP
  IF e.usuario_id IS DISTINCT FROM p_usuario OR e.created_at IS NULL THEN RAISE EXCEPTION 'ZX_IDENTIDAD_MOVIMIENTO'; END IF;
  IF anterior IS NOT NULL THEN
   IF e.created_at<anterior OR estado='fuera' THEN RAISE EXCEPTION 'ZX_SECUENCIA'; END IF;
   t:=floor(extract(epoch FROM e.created_at-anterior))::integer;
   CASE estado WHEN 'dentro' THEN trabajo:=trabajo+t; WHEN 'descanso' THEN descanso:=descanso+t; WHEN 'comida' THEN comida:=comida+t; ELSE RAISE EXCEPTION 'ZX_SECUENCIA'; END CASE;
  END IF;
  IF estado='fuera' AND anterior IS NULL AND e.tipo='entrada' AND e.created_at=j.entrada THEN estado:='dentro';
  ELSIF estado='dentro' AND e.tipo='inicio_descanso' THEN estado:='descanso';
  ELSIF estado='descanso' AND e.tipo='fin_descanso' THEN estado:='dentro';
  ELSIF estado='dentro' AND e.tipo='inicio_comida' THEN estado:='comida';
  ELSIF estado='comida' AND e.tipo='fin_comida' THEN estado:='dentro';
  ELSIF estado='dentro' AND e.tipo='salida' THEN estado:='fuera';
  ELSE RAISE EXCEPTION 'ZX_SECUENCIA'; END IF;
  anterior:=e.created_at;
 END LOOP;
 IF estado<>'fuera' THEN RAISE EXCEPTION 'ZX_ABIERTA'; END IF;
 inicio_local:=j.entrada AT TIME ZONE p_zona; fin_local:=anterior AT TIME ZONE p_zona;
 IF inicio_local::date IS DISTINCT FROM j.fecha THEN RAISE EXCEPTION 'ZX_FECHA'; END IF;
 extra:=greatest(0,trabajo-j.segundos_objetivo); faltante:=greatest(0,j.segundos_objetivo-trabajo); m:=extra/60;
 -- Todos los cambios están en la misma transacción; un error revierte el conjunto.
 SELECT * INTO h FROM pg_temp.zx_horas_extra WHERE jornada_id=j.id::text FOR UPDATE;
 existe_extra:=FOUND;
 IF existe_extra AND h.usuario_id IS DISTINCT FROM p_usuario THEN RAISE EXCEPTION 'ZX_IDENTIDAD_EXTRA'; END IF;
 SELECT count(*) INTO n_agenda FROM pg_temp.zx_agenda WHERE origen='fichaje_extra' AND origen_id=j.id::text;
 IF n_agenda>1 OR EXISTS(SELECT 1 FROM pg_temp.zx_agenda WHERE origen='fichaje_extra' AND origen_id=j.id::text AND usuario_id IS DISTINCT FROM p_usuario) THEN RAISE EXCEPTION 'ZX_AGENDA'; END IF;
 UPDATE pg_temp.zx_jornadas SET salida=anterior,estado='cerrada',
 segundos_trabajados=trabajo,segundos_descanso=descanso,segundos_comida=comida,segundos_extra=extra,segundos_faltantes=faltante,
 minutos_trabajados=trabajo/60,minutos_descanso=descanso/60,minutos_comida=comida/60,minutos_objetivo=j.segundos_objetivo/60,minutos_extra=m,minutos_faltantes=faltante/60,horas_extra=m WHERE id=j.id;
 IF NOT (existe_extra AND h.estado IN ('pagada','cobrada')) THEN
  IF m=0 THEN
   IF existe_extra THEN DELETE FROM pg_temp.zx_horas_extra WHERE id=h.id; END IF;
  ELSE
   precio:=coalesce(h.precio_hora,CASE WHEN j.es_festivo AND j.config_precio_extra_festiva>0 THEN j.config_precio_extra_festiva ELSE j.config_precio_extra END);
   IF precio IS NULL OR precio<0 THEN RAISE EXCEPTION 'ZX_PRECIO'; END IF;
   IF existe_extra THEN
    UPDATE pg_temp.zx_horas_extra SET minutos=m,horas_decimal=round(m::numeric/60,4),precio_hora=precio,importe=round(m*precio/60,2),tipo=CASE WHEN j.es_festivo THEN 'festivo' ELSE 'normal' END,observacion=coalesce(j.observacion_laboral,'') WHERE id=h.id;
   ELSE
    INSERT INTO pg_temp.zx_horas_extra(jornada_id,usuario_id,usuario,nombre,fecha,tipo,minutos,horas_decimal,precio_hora,importe,estado,observacion)
    VALUES(j.id::text,p_usuario,j.usuario,j.nombre,j.fecha,CASE WHEN j.es_festivo THEN 'festivo' ELSE 'normal' END,m,round(m::numeric/60,4),precio,round(m*precio/60,2),'pendiente',coalesce(j.observacion_laboral,''));
   END IF;
  END IF;
 END IF;
 IF m>0 AND n_agenda=0 THEN
  INSERT INTO pg_temp.zx_agenda(titulo,tipo,descripcion,fecha_inicio,fecha_fin,hora_inicio,hora_fin,usuario_id,usuario,origen,origen_id,estado)
  VALUES('Trabajo extraordinario - '||coalesce(nullif(j.nombre,''),nullif(j.usuario,''),p_usuario),'horas_extra','Jornada cerrada con '||m||' minutos de horas extra.',inicio_local::date,fin_local::date,inicio_local::time,fin_local::time,p_usuario,j.usuario,'fichaje_extra',j.id::text,'activo');
 END IF;
END $f$;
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
