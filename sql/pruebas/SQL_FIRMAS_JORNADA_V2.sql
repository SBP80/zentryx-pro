-- Firma manuscrita de jornada V2, exclusivamente Pruebas.
-- La imagen y el contexto se conservan; no equivale a firma cualificada.
CREATE TABLE public.firmas_jornada_diaria (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 propietario uuid NOT NULL,
 usuario_id text NOT NULL,
 empresa_id text NOT NULL,
 fecha date NOT NULL CHECK(extract(isodow FROM fecha) BETWEEN 1 AND 5),
 solicitud_id uuid NOT NULL,
 firma_png text NOT NULL CHECK(length(firma_png) BETWEEN 50 AND 350000),
 contexto jsonb NOT NULL CHECK(jsonb_typeof(contexto)='object' AND pg_column_size(contexto)<=262144),
 firmada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(propietario,solicitud_id)
);
CREATE INDEX zx_firma_propietario_fecha_v2 ON public.firmas_jornada_diaria(propietario,empresa_id,usuario_id,fecha,firmada_en DESC,id DESC);
ALTER TABLE public.firmas_jornada_diaria ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.firmas_jornada_diaria FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION zx_rls_privado.firma_guardar_propia_v2(p_fecha date,p_firma_png text,p_contexto jsonb,p_solicitud uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; actual jsonb; imagen bytea; r public.firmas_jornada_diaria%ROWTYPE;
BEGIN
 actual:=zx_rls_privado.firma_contexto_propio_v2(p_fecha);
 SELECT x.usuario_id,x.empresa_id INTO STRICT p FROM zx_identidad_privada.contexto_empresa((auth.jwt()->>'session_id')::uuid) x;
 IF p_solicitud IS NULL OR p_contexto IS DISTINCT FROM actual THEN RAISE EXCEPTION 'Revisa la jornada antes de firmar' USING ERRCODE='22023';END IF;
 IF p_firma_png IS NULL OR length(p_firma_png) NOT BETWEEN 50 AND 350000 OR p_firma_png !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'Imagen no valida' USING ERRCODE='22023';END IF;
 imagen:=decode(substring(p_firma_png FROM 23),'base64');
 IF octet_length(imagen)<45 OR substring(imagen FROM 1 FOR 16)<>decode('89504e470d0a1a0a0000000d49484452','hex') OR substring(imagen FROM octet_length(imagen)-11 FOR 12)<>decode('0000000049454e44ae426082','hex') THEN RAISE EXCEPTION 'Cabecera PNG no valida' USING ERRCODE='22023';END IF;
 IF (get_byte(imagen,16)*16777216::bigint+get_byte(imagen,17)*65536+get_byte(imagen,18)*256+get_byte(imagen,19)) NOT BETWEEN 1 AND 2048 OR (get_byte(imagen,20)*16777216::bigint+get_byte(imagen,21)*65536+get_byte(imagen,22)*256+get_byte(imagen,23)) NOT BETWEEN 1 AND 2048 THEN RAISE EXCEPTION 'Dimensiones no validas' USING ERRCODE='22023';END IF;
 INSERT INTO public.firmas_jornada_diaria(propietario,usuario_id,empresa_id,fecha,solicitud_id,firma_png,contexto)
 VALUES(auth.uid(),p.usuario_id::text,p.empresa_id,p_fecha,p_solicitud,p_firma_png,actual)
 ON CONFLICT(propietario,solicitud_id) DO NOTHING;
 SELECT * INTO STRICT r FROM public.firmas_jornada_diaria WHERE propietario=auth.uid() AND solicitud_id=p_solicitud;
 IF r.usuario_id<>p.usuario_id::text OR r.empresa_id<>p.empresa_id OR r.fecha<>p_fecha OR r.firma_png<>p_firma_png OR r.contexto IS DISTINCT FROM actual THEN RAISE EXCEPTION 'Solicitud ya utilizada' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('id',r.id,'fecha',r.fecha,'firmada_en',r.firmada_en,'estado','vigente');
END $f$;
CREATE FUNCTION zx_rls_privado.firma_estado_propio_v2(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; actual jsonb; r public.firmas_jornada_diaria%ROWTYPE;
BEGIN
 -- Comprueba sesión y módulo incluso cuando el día ya no tiene una jornada válida.
 SELECT x.usuario_id,x.empresa_id INTO p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb
 AND (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('administrador','desarrollador','developer','dev')
 OR (pg_catalog.lower(pg_catalog.btrim(x.rol)) IN ('usuario','gerente','supervisor','encargado','administrativo','comercial','tecnico','operario','oficina') AND x.permisos->'modulos'->'fichaje'='true'::jsonb));
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM public.firmas_jornada_diaria WHERE propietario=auth.uid() AND usuario_id=p.usuario_id::text AND empresa_id=p.empresa_id AND fecha=p_fecha ORDER BY firmada_en DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('estado','sin_firma','fecha',p_fecha);END IF;
 BEGIN actual:=zx_rls_privado.firma_contexto_propio_v2(p_fecha); EXCEPTION WHEN invalid_parameter_value THEN actual:=NULL;END;
 RETURN jsonb_build_object('id',r.id,'fecha',r.fecha,'firmada_en',r.firmada_en,'estado',CASE WHEN actual IS NOT NULL AND actual=r.contexto THEN 'vigente' ELSE 'revisar' END);
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.firma_guardar_propia_v2(date,text,jsonb,uuid),zx_rls_privado.firma_estado_propio_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION zx_rls_privado.firma_guardar_propia_v2(date,text,jsonb,uuid),zx_rls_privado.firma_estado_propio_v2(date) TO authenticated;
CREATE FUNCTION public.zx_firma_guardar_v2(p_fecha date,p_firma_png text,p_contexto jsonb,p_solicitud uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.firma_guardar_propia_v2(p_fecha,p_firma_png,p_contexto,p_solicitud) $f$;
CREATE FUNCTION public.zx_firma_estado_v2(p_fecha date) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.firma_estado_propio_v2(p_fecha) $f$;
REVOKE ALL ON FUNCTION public.zx_firma_guardar_v2(date,text,jsonb,uuid),public.zx_firma_estado_v2(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.zx_firma_guardar_v2(date,text,jsonb,uuid),public.zx_firma_estado_v2(date) TO authenticated;