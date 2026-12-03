-- Lectura completa del historial propio de movimientos V1, solo Pruebas.
-- No acredita sincronización del dispositivo ni autoriza escrituras.
CREATE FUNCTION zx_rls_privado.historial_movimientos_pruebas_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; j record; e record; identidad jsonb; resultado jsonb:='[]'; eventos jsonb; ids uuid[]:=ARRAY[]::uuid[]; ultimo timestamptz; estado text:='fuera'; n int; total int; valido boolean:=true; motivo text:='ZX_HISTORIAL_NO_VERIFICADO';
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO STRICT p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb;
 identidad:=jsonb_build_object('version',1,'entorno','pruebas','propietario',auth.uid(),'usuario_id',p.usuario_id,'empresa_id',p.empresa_id,'leida_en',statement_timestamp(),'escritura_permitida',false,'borrado_local_permitido',false,'sincronizacion_dispositivo_verificada',false);
 SELECT count(*) INTO total FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id;
 IF total>366 OR (SELECT count(*) FROM public.fichajes x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id)>36600 THEN
 RETURN identidad||jsonb_build_object('cobertura_completa',false,'otras_jornadas_abiertas',null,'jornadas','[]'::jsonb,'motivo','ZX_HISTORIAL_SUPERA_LIMITE');END IF;
 IF EXISTS(SELECT 1 FROM public.fichajes x LEFT JOIN public.jornadas y ON y.id=x.jornada_id AND y.usuario_id=x.usuario_id AND y.empresa_id=x.empresa_id WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND y.id IS NULL) THEN valido:=false;END IF;
 IF valido THEN
 <<jornadas>>
 FOR j IN SELECT x.id,x.operacion_id,x.fecha,x.entrada,x.salida,x.estado,x.es_festivo,x.tipo_ausencia FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id ORDER BY x.entrada NULLS FIRST,x.id LOOP
  IF estado<>'fuera' OR j.operacion_id IS NULL OR j.operacion_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR j.operacion_id=ANY(ids) OR j.fecha IS NULL OR j.entrada IS NULL OR NOT isfinite(j.entrada) OR j.es_festivo IS NULL OR j.tipo_ausencia IS NOT NULL OR j.estado NOT IN ('abierta','cerrada') OR j.fecha<>(j.entrada AT TIME ZONE 'Europe/Madrid')::date OR (extract(isodow FROM j.fecha)>=6 AND NOT j.es_festivo) OR (ultimo IS NOT NULL AND j.entrada<ultimo) THEN valido:=false;EXIT jornadas;END IF;
  ids:=array_append(ids,j.operacion_id);eventos:='[]'::jsonb;n:=0;
  FOR e IN SELECT x.operacion_id,x.tipo,x.created_at,x.fecha FROM public.fichajes x WHERE x.jornada_id=j.id AND x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id ORDER BY x.created_at NULLS FIRST,x.id LOOP
   n:=n+1;
   IF n>100 OR e.operacion_id IS NULL OR e.operacion_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR e.operacion_id=ANY(ids) OR e.created_at IS NULL OR NOT isfinite(e.created_at) OR e.fecha IS DISTINCT FROM e.created_at OR e.created_at>statement_timestamp() OR (ultimo IS NOT NULL AND e.created_at<ultimo) OR (n=1 AND (e.tipo<>'entrada' OR e.created_at<>j.entrada)) OR (n>1 AND estado='fuera') THEN valido:=false;EXIT jornadas;END IF;
   estado:=CASE WHEN estado='fuera' AND e.tipo='entrada' THEN 'dentro' WHEN estado='dentro' AND e.tipo='inicio_descanso' THEN 'descanso' WHEN estado='dentro' AND e.tipo='inicio_comida' THEN 'comida' WHEN estado='descanso' AND e.tipo='fin_descanso' THEN 'dentro' WHEN estado='comida' AND e.tipo='fin_comida' THEN 'dentro' WHEN estado='dentro' AND e.tipo='salida' THEN 'fuera' ELSE NULL END;
   IF estado IS NULL THEN valido:=false;EXIT jornadas;END IF;
   ids:=array_append(ids,e.operacion_id);ultimo:=e.created_at;
   eventos:=eventos||jsonb_build_array(jsonb_build_object('id',e.operacion_id,'tipo',e.tipo,'fecha',to_char(e.created_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));
  END LOOP;
  IF n=0 OR (j.estado='cerrada' AND (estado<>'fuera' OR j.salida IS DISTINCT FROM ultimo)) OR (j.estado='abierta' AND (estado='fuera' OR j.salida IS NOT NULL)) THEN valido:=false;EXIT jornadas;END IF;
  resultado:=resultado||jsonb_build_array(jsonb_build_object('id',j.operacion_id,'fecha',j.fecha,'festivo',j.es_festivo,'eventos',eventos));
 END LOOP jornadas;
 END IF;
 IF NOT valido OR jsonb_array_length(resultado)<>total THEN RETURN identidad||jsonb_build_object('cobertura_completa',false,'otras_jornadas_abiertas',null,'jornadas','[]'::jsonb,'motivo',motivo);END IF;
 -- Todas las jornadas de esta cuenta están incluidas, también la abierta si existe.
 RETURN identidad||jsonb_build_object('cobertura_completa',true,'otras_jornadas_abiertas',false,'jornadas',resultado,'motivo',null);
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.historial_movimientos_pruebas_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION zx_rls_privado.historial_movimientos_pruebas_v1() TO authenticated;
CREATE FUNCTION public.zx_historial_movimientos_pruebas_v1() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.historial_movimientos_pruebas_v1() $f$;
REVOKE ALL ON FUNCTION public.zx_historial_movimientos_pruebas_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zx_historial_movimientos_pruebas_v1() TO authenticated;