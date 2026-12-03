-- Contexto de firma V2: solo lectura, identidad vigente y empresa verificada.
CREATE FUNCTION zx_rls_privado.firma_contexto_propio_v2(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; resultado jsonb;
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO p
 FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb
 AND (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('administrador','desarrollador','developer','dev')
 OR (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('usuario','gerente','supervisor','encargado','administrativo','comercial','tecnico','operario','oficina') AND x.permisos->'modulos'->'fichaje'='true'::jsonb));
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501'; END IF;
 IF p_fecha IS NULL OR extract(isodow FROM p_fecha) NOT BETWEEN 1 AND 5 OR p_fecha>(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date THEN RAISE EXCEPTION 'Fecha no valida' USING ERRCODE='22023';END IF;
 WITH j AS MATERIALIZED (
 SELECT id,estado,entrada,salida,segundos_objetivo,minutos_objetivo,segundos_trabajados,minutos_trabajados,segundos_descanso,segundos_comida,segundos_extra,segundos_faltantes,minutos_justificados,es_festivo,tipo_festivo,tipo_ausencia,config_hora_entrada,config_hora_salida
 FROM public.jornadas WHERE usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha=p_fecha
 ), f AS MATERIALIZED (
 SELECT f.id,f.jornada_id,f.tipo,f.created_at,f.fecha,f.usuario_id,f.empresa_id FROM public.fichajes f JOIN j ON j.id=f.jornada_id
 )
 SELECT CASE WHEN count(*)=0 OR bool_or(j.estado IS DISTINCT FROM 'cerrada' OR j.entrada IS NULL OR j.salida IS NULL OR j.salida<j.entrada
 OR j.segundos_trabajados IS NULL OR j.segundos_trabajados<0 OR j.segundos_objetivo IS NULL OR j.segundos_objetivo<0
 OR (SELECT count(*) FROM f WHERE f.jornada_id=j.id AND f.tipo='entrada')<>1
 OR (SELECT count(*) FROM f WHERE f.jornada_id=j.id AND f.tipo='salida')<>1
 OR NOT EXISTS(SELECT 1 FROM f WHERE f.jornada_id=j.id AND f.tipo='entrada' AND f.created_at=j.entrada)
 OR NOT EXISTS(SELECT 1 FROM f WHERE f.jornada_id=j.id AND f.tipo='salida' AND f.created_at=j.salida)
 OR EXISTS(SELECT 1 FROM f WHERE f.jornada_id=j.id AND (f.usuario_id IS DISTINCT FROM p.usuario_id::text OR f.empresa_id IS DISTINCT FROM p.empresa_id OR f.created_at IS NULL OR f.created_at<j.entrada OR f.created_at>j.salida OR f.tipo IS NULL OR f.tipo NOT IN ('entrada','salida','inicio_descanso','fin_descanso','inicio_comida','fin_comida'))))
 THEN NULL ELSE jsonb_build_object('version',2,'fecha',p_fecha,'jornadas',jsonb_agg(to_jsonb(j) ORDER BY j.id),'fichajes',(SELECT jsonb_agg(to_jsonb(f)-'usuario_id'-'empresa_id' ORDER BY f.created_at,f.id) FROM f)) END
 INTO resultado FROM j;
 IF resultado IS NULL THEN RAISE EXCEPTION 'Jornada no disponible o incompleta' USING ERRCODE='22023'; END IF;
 RETURN resultado;
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.firma_contexto_propio_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION zx_rls_privado.firma_contexto_propio_v2(date) TO authenticated;
CREATE FUNCTION public.zx_firma_contexto_v2(p_fecha date) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.firma_contexto_propio_v2(p_fecha) $f$;
REVOKE ALL ON FUNCTION public.zx_firma_contexto_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zx_firma_contexto_v2(date) TO authenticated;