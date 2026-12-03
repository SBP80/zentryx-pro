-- Borrador semanal V2. Solo lectura de datos propios y marcas vigentes.
CREATE FUNCTION zx_rls_privado.parte_semanal_propio_v2(p_desde date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; d date; hoy date:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date; c jsonb; j jsonb; s public.firmas_jornada_diaria%ROWTYPE; filas jsonb:='[]'; estado text; total bigint:=0; ordinario int; n int; firmadas int:=0;
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb
 AND (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('administrador','desarrollador','developer','dev')
 OR (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('usuario','gerente','supervisor','encargado','administrativo','comercial','tecnico','operario','oficina') AND x.permisos->'modulos'->'fichaje'='true'::jsonb));
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';END IF;
 IF p_desde IS NULL OR NOT isfinite(p_desde) OR extract(isodow FROM p_desde)<>1 OR p_desde>hoy OR p_desde<date '2000-01-01' THEN RAISE EXCEPTION 'Semana no valida' USING ERRCODE='22023';END IF;
 FOR i IN 0..4 LOOP
 d:=p_desde+i;c:=NULL;j:=NULL;ordinario:=NULL;s:=NULL;
 IF d>hoy THEN estado:='futuro';
 ELSE
 SELECT count(*) INTO n FROM public.jornadas WHERE usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha=d;
 IF n=0 THEN estado:='sin_registros';
 ELSIF n<>1 THEN estado:='revisar_jornada';
 ELSE
 BEGIN c:=zx_rls_privado.firma_contexto_propio_v2(d);EXCEPTION WHEN invalid_parameter_value THEN c:=NULL;END;
 IF c IS NULL OR jsonb_array_length(c->'jornadas')<>1 THEN estado:='revisar_jornada';
 ELSE
 j:=c->'jornadas'->0;
 IF coalesce((j->>'es_festivo')::boolean,false) OR nullif(j->>'tipo_ausencia','') IS NOT NULL OR (j->>'segundos_extra')::int IS DISTINCT FROM greatest(0,(j->>'segundos_trabajados')::int-(j->>'segundos_objetivo')::int) THEN estado:='revisar_jornada';
 ELSE
 ordinario:=least((j->>'segundos_trabajados')::int,(j->>'segundos_objetivo')::int);total:=total+ordinario;
 SELECT * INTO s FROM public.firmas_jornada_diaria WHERE propietario=auth.uid() AND usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha=d ORDER BY firmada_en DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN estado:='sin_firma';
 ELSIF s.contexto IS DISTINCT FROM c THEN estado:='revisar_firma';
 ELSE estado:='firma_vigente';firmadas:=firmadas+1;END IF;
 END IF;
 END IF;
 END IF;
 END IF;
 filas:=filas||jsonb_build_array(jsonb_build_object('fecha',d,'estado',estado,'ordinario_seg',ordinario,'entrada',j->'entrada','salida',j->'salida','firma_png',CASE WHEN estado='firma_vigente' THEN s.firma_png ELSE NULL END));
 END LOOP;
 RETURN jsonb_build_object('version',2,'desde',p_desde,'hasta',p_desde+4,'dias',filas,'firmadas',firmadas,'ordinario_seg',total,'definitivo',false,'envio_permitido',false);
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.parte_semanal_propio_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION zx_rls_privado.parte_semanal_propio_v2(date) TO authenticated;
CREATE FUNCTION public.zx_parte_semanal_v2(p_desde date) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.parte_semanal_propio_v2(p_desde) $f$;
REVOKE ALL ON FUNCTION public.zx_parte_semanal_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zx_parte_semanal_v2(date) TO authenticated;