-- CANDIDATO DE LABORATORIO: NO INSTALAR. No concede permisos ni cambia roles.
-- Únicamente añade pausas a una jornada abierta, no abre ni cierra jornadas.
CREATE FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(
 p_sesion uuid,p_jornada uuid,p_operacion uuid,p_previo uuid,p_tipo text,p_instante timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; j record; e record; st text:='fuera'; ultimo timestamptz; prev uuid; n int:=0; repetido boolean:=false; coincide boolean:=false;
BEGIN
 IF current_user<>'zx_fichaje_escritura_prueba' OR current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'ZX_ROL_O_TRANSACCION_INVALIDA' USING ERRCODE='42501';END IF;
 SELECT x.usuario_id,x.empresa_id INTO STRICT p FROM zx_identidad_privada.contexto_empresa(p_sesion) x
 WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb;
 IF p_jornada IS NULL OR p_operacion IS NULL OR p_previo IS NULL OR p_operacion=p_previo OR p_operacion=p_jornada OR p_previo=p_jornada
 OR EXISTS(SELECT 1 FROM unnest(ARRAY[p_jornada,p_operacion,p_previo]) q WHERE q::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
 OR p_tipo IS NULL OR p_tipo NOT IN ('inicio_descanso','fin_descanso','inicio_comida','fin_comida') OR p_instante IS NULL OR NOT isfinite(p_instante) OR p_instante>clock_timestamp() THEN RAISE EXCEPTION 'ZX_MOVIMIENTO_INVALIDO' USING ERRCODE='22023';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('zx_importar:'||p.usuario_id::text,0)) THEN RAISE EXCEPTION 'ZX_MOVIMIENTO_EN_CURSO' USING ERRCODE='55P03';END IF;
 SELECT x.id,x.entrada,x.salida,x.fecha,x.estado,x.usuario,x.nombre,x.config_origen,x.tipo_ausencia INTO j
 FROM public.jornadas x WHERE x.operacion_id=p_jornada AND x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'ZX_JORNADA_NO_DISPONIBLE' USING ERRCODE='22023';END IF;
 IF j.entrada IS NULL OR j.fecha IS NULL OR j.fecha<>(j.entrada AT TIME ZONE 'Europe/Madrid')::date OR j.config_origen IS DISTINCT FROM 'snapshot_jornada_v1' OR j.tipo_ausencia IS NOT NULL THEN RAISE EXCEPTION 'ZX_JORNADA_NO_VERIFICADA' USING ERRCODE='22023';END IF;
 FOR e IN SELECT x.operacion_id,x.tipo,x.created_at,x.fecha FROM public.fichajes x WHERE x.jornada_id=j.id AND x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id ORDER BY x.created_at NULLS FIRST,x.id LOOP
  n:=n+1;
  IF n>100 OR e.operacion_id IS NULL OR e.operacion_id=p_jornada OR e.created_at IS NULL OR NOT isfinite(e.created_at) OR e.created_at>clock_timestamp() OR e.fecha IS DISTINCT FROM e.created_at OR (ultimo IS NOT NULL AND e.created_at<ultimo) OR (n=1 AND (e.tipo<>'entrada' OR e.created_at<>j.entrada)) OR (n>1 AND st='fuera') THEN RAISE EXCEPTION 'ZX_HISTORIAL_INVALIDO' USING ERRCODE='22023';END IF;
  st:=CASE WHEN st='fuera' AND e.tipo='entrada' THEN 'dentro' WHEN st='dentro' AND e.tipo='inicio_descanso' THEN 'descanso' WHEN st='dentro' AND e.tipo='inicio_comida' THEN 'comida' WHEN st='descanso' AND e.tipo='fin_descanso' THEN 'dentro' WHEN st='comida' AND e.tipo='fin_comida' THEN 'dentro' WHEN st='dentro' AND e.tipo='salida' THEN 'fuera' ELSE NULL END;
  IF st IS NULL THEN RAISE EXCEPTION 'ZX_HISTORIAL_INVALIDO' USING ERRCODE='22023';END IF;
  IF e.operacion_id=p_operacion THEN repetido:=true;coincide:=e.tipo=p_tipo AND e.created_at=p_instante AND prev IS NOT DISTINCT FROM p_previo;END IF;
  ultimo:=e.created_at;prev:=e.operacion_id;
 END LOOP;
 IF n=0 OR (j.estado='cerrada' AND (st<>'fuera' OR j.salida IS DISTINCT FROM ultimo)) OR (j.estado='abierta' AND (st='fuera' OR j.salida IS NOT NULL)) OR j.estado NOT IN ('abierta','cerrada') THEN RAISE EXCEPTION 'ZX_HISTORIAL_INVALIDO' USING ERRCODE='22023';END IF;
 IF repetido THEN
  IF NOT coincide THEN RAISE EXCEPTION 'ZX_CONFLICTO_OPERACION' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('version',1,'operacion_id',p_operacion,'jornada_id',p_jornada,'repetido',true,'pendiente_commit',true);
 END IF;
 IF j.estado<>'abierta' OR j.fecha<>(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date OR (p_instante AT TIME ZONE 'Europe/Madrid')::date<>j.fecha OR n>=100 OR (SELECT count(*) FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND x.estado='abierta')<>1 THEN RAISE EXCEPTION 'ZX_JORNADA_NO_ADMITIDA' USING ERRCODE='22023';END IF;
 IF prev IS DISTINCT FROM p_previo OR p_instante<=ultimo OR EXISTS(SELECT 1 FROM public.fichajes x WHERE x.operacion_id=p_operacion) OR EXISTS(SELECT 1 FROM public.jornadas x WHERE x.operacion_id=p_operacion) THEN RAISE EXCEPTION 'ZX_CONFLICTO_OPERACION' USING ERRCODE='22023';END IF;
 IF NOT ((st='dentro' AND p_tipo IN ('inicio_descanso','inicio_comida')) OR (st='descanso' AND p_tipo='fin_descanso') OR (st='comida' AND p_tipo='fin_comida')) THEN RAISE EXCEPTION 'ZX_TRANSICION_INVALIDA' USING ERRCODE='22023';END IF;
 INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre)
 VALUES(p.usuario_id::text,p.empresa_id,j.id,p_tipo,p_instante,p_instante,p_operacion,j.usuario,j.nombre);
 RETURN jsonb_build_object('version',1,'operacion_id',p_operacion,'jornada_id',p_jornada,'repetido',false,'pendiente_commit',true);
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';
END $f$;
REVOKE ALL ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
