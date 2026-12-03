-- Cotejo de sincronización V1. Exclusivamente Pruebas. Solo lectura.
-- No acredita sincronización del dispositivo ni autoriza avisos o envíos.
CREATE FUNCTION zx_rls_privado.cotejo_jornada_pruebas_v1(p_jornada jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; j public.jornadas%ROWTYPE; d date; op uuid; a jsonb; b jsonb; ini timestamptz; fin timestamptz; n int; ok int; mins int; trabajado int; respuesta text;
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_jornada) IS DISTINCT FROM 'object' OR NOT (p_jornada ?& ARRAY['id','fecha','festivo','eventos']) OR (SELECT count(*) FROM jsonb_object_keys(p_jornada))<>4 OR p_jornada->'festivo' IS DISTINCT FROM 'false'::jsonb OR jsonb_typeof(p_jornada->'eventos') IS DISTINCT FROM 'array' OR coalesce(p_jornada->>'fecha','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 IF jsonb_array_length(p_jornada->'eventos')<>2 THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 a:=p_jornada->'eventos'->0;b:=p_jornada->'eventos'->1;
 IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR jsonb_typeof(b) IS DISTINCT FROM 'object' OR NOT (a ?& ARRAY['id','tipo','fecha']) OR NOT (b ?& ARRAY['id','tipo','fecha']) OR (SELECT count(*) FROM jsonb_object_keys(a))<>3 OR (SELECT count(*) FROM jsonb_object_keys(b))<>3 OR a->>'tipo' IS DISTINCT FROM 'entrada' OR b->>'tipo' IS DISTINCT FROM 'salida' THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_jornada->>'id',a->>'id',b->>'id']) x WHERE x IS NULL OR x !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') OR (SELECT count(DISTINCT x) FROM unnest(ARRAY[p_jornada->>'id',a->>'id',b->>'id']) x)<>3 THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[a->>'fecha',b->>'fecha']) x WHERE x IS NULL OR x !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$') THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 d:=(p_jornada->>'fecha')::date;op:=(p_jornada->>'id')::uuid;ini:=(a->>'fecha')::timestamptz;fin:=(b->>'fecha')::timestamptz;
 IF to_char(ini,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>a->>'fecha' OR to_char(fin,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>b->>'fecha' OR d::text<>p_jornada->>'fecha' OR d NOT BETWEEN date '2026-11-30' AND date '2026-12-03' OR d>(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date OR fin<=ini OR (ini AT TIME ZONE 'Europe/Madrid')::date<>d OR (fin AT TIME ZONE 'Europe/Madrid')::date<>d THEN RAISE EXCEPTION 'ZX_JORNADA_INVALIDA' USING ERRCODE='22023';END IF;
 SELECT count(*) INTO n FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND (x.fecha=d OR x.operacion_id=op);
 respuesta:='revisar';
 IF n=0 AND NOT EXISTS(SELECT 1 FROM public.fichajes x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND (x.operacion_id IN ((a->>'id')::uuid,(b->>'id')::uuid) OR (x.created_at AT TIME ZONE 'Europe/Madrid')::date=d)) AND NOT EXISTS(SELECT 1 FROM public.horas_extra_pro x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND x.fecha=d) THEN respuesta:='sin_registro';
 ELSIF n=1 THEN
 SELECT * INTO j FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND (x.fecha=d OR x.operacion_id=op);
 trabajado:=floor(extract(epoch FROM fin-ini))::int;
 IF j.fecha=d AND j.operacion_id=op AND j.estado='cerrada' AND j.entrada=ini AND j.salida=fin AND j.es_festivo IS FALSE AND j.tipo_ausencia IS NULL AND j.segundos_descanso=0 AND j.segundos_comida=0 AND j.minutos_justificados=0 AND j.segundos_trabajados=trabajado AND j.segundos_objetivo BETWEEN 60 AND 86400 AND j.segundos_extra=greatest(0,trabajado-j.segundos_objetivo) AND j.minutos_extra=j.segundos_extra/60 THEN
 SELECT count(*),count(*) FILTER(WHERE f.usuario_id=p.usuario_id::text AND f.empresa_id=p.empresa_id AND f.jornada_id=j.id AND ((f.tipo='entrada' AND f.operacion_id=(a->>'id')::uuid AND f.created_at=ini) OR (f.tipo='salida' AND f.operacion_id=(b->>'id')::uuid AND f.created_at=fin))) INTO n,ok FROM public.fichajes f WHERE f.jornada_id=j.id OR (f.usuario_id=p.usuario_id::text AND f.empresa_id=p.empresa_id AND ((f.created_at AT TIME ZONE 'Europe/Madrid')::date=d OR f.operacion_id IN ((a->>'id')::uuid,(b->>'id')::uuid)));
 IF n=2 AND ok=2 THEN
 mins:=j.minutos_extra;
 SELECT count(*),count(*) FILTER(WHERE e.usuario_id=p.usuario_id::text AND e.empresa_id=p.empresa_id AND e.jornada_id_num=j.id AND e.fecha=d AND e.tipo='normal' AND e.minutos=mins AND e.precio_hora=j.config_precio_extra AND e.importe=round(mins*j.config_precio_extra/60,2)) INTO n,ok FROM public.horas_extra_pro e WHERE e.jornada_id_num=j.id OR (e.usuario_id=p.usuario_id::text AND e.empresa_id=p.empresa_id AND e.fecha=d);
 IF (mins=0 AND n=0) OR (mins>0 AND n=1 AND ok=1) THEN respuesta:='coincide';END IF;
 END IF;
 END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'fecha',d,'id_local',op,'estado',respuesta,'borrado_local_permitido',false,'sincronizacion_dispositivo_verificada',false,'leida_en',clock_timestamp());
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.cotejo_jornada_pruebas_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION zx_rls_privado.cotejo_jornada_pruebas_v1(jsonb) TO authenticated;
CREATE FUNCTION public.zx_cotejo_jornada_pruebas_v1(p_jornada jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.cotejo_jornada_pruebas_v1(p_jornada) $f$;
REVOKE ALL ON FUNCTION public.zx_cotejo_jornada_pruebas_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zx_cotejo_jornada_pruebas_v1(jsonb) TO authenticated;