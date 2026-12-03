-- Lectura semanal de horas extra V2, solo para vista previa de Pruebas.
CREATE FUNCTION zx_rls_privado.extras_semana_propia_v2(p_desde date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; hoy date:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date; resultado jsonb;
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.modulos->'inicio'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb
 AND (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('administrador','desarrollador','developer','dev')
 OR (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('usuario','gerente','supervisor','encargado','administrativo','comercial','tecnico','operario','oficina') AND x.permisos->'modulos'->'horas_extra'='true'::jsonb));
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';END IF;
 IF p_desde IS NULL OR NOT isfinite(p_desde) OR extract(isodow FROM p_desde)<>5 OR p_desde>hoy OR p_desde<date '2000-01-01' THEN RAISE EXCEPTION 'Semana no valida' USING ERRCODE='22023';END IF;
 WITH j AS MATERIALIZED (
 SELECT id::text AS id,fecha,estado,entrada,salida,segundos_objetivo,minutos_objetivo,segundos_trabajados,segundos_extra,minutos_extra,es_festivo,tipo_festivo,config_precio_extra,config_precio_extra_festiva
 FROM public.jornadas WHERE usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha BETWEEN p_desde AND p_desde+6
 ), r AS MATERIALIZED (
 SELECT id,jornada_id,fecha,tipo,minutos,importe,precio_hora,estado FROM public.horas_extra_pro WHERE usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha BETWEEN p_desde AND p_desde+6
 ), f AS MATERIALIZED (
 SELECT f.id::text AS id,f.jornada_id::text AS jornada_id,f.tipo,f.created_at FROM public.fichajes f JOIN j ON j.id=f.jornada_id::text WHERE f.usuario_id=p.usuario_id::text AND f.empresa_id=p.empresa_id
 )
 SELECT jsonb_build_object('version',2,'desde',p_desde,'hasta',p_desde+6,'hoy',hoy,'definitivo',false,'envio_permitido',false,
 'jornadas',(SELECT coalesce(jsonb_agg(to_jsonb(j) ORDER BY fecha,id),'[]') FROM j),
 'registros',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY fecha,id),'[]') FROM r),
 'eventos',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY created_at,id),'[]') FROM f),
 'conflicto_empresa',EXISTS(SELECT 1 FROM public.fichajes a JOIN j ON j.id=a.jornada_id::text WHERE a.usuario_id IS DISTINCT FROM p.usuario_id::text OR a.empresa_id IS DISTINCT FROM p.empresa_id))
 INTO resultado;
 IF pg_column_size(resultado)>524288 THEN RAISE EXCEPTION 'Demasiados registros para vista previa' USING ERRCODE='22023';END IF;
 RETURN resultado;
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.extras_semana_propia_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION zx_rls_privado.extras_semana_propia_v2(date) TO authenticated;
CREATE FUNCTION public.zx_horas_extra_semanal_v2(p_desde date) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.extras_semana_propia_v2(p_desde) $f$;
REVOKE ALL ON FUNCTION public.zx_horas_extra_semanal_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zx_horas_extra_semanal_v2(date) TO authenticated;