-- Diagnóstico de avisos V1, solo Pruebas. No envía ni acredita sincronización.
CREATE FUNCTION zx_rls_privado.estado_avisos_pruebas_v1()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; h public.horarios_usuario%ROWTYPE; n int; hoy date:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date; lunes date; viernes date; normales jsonb; extras jsonb; faltantes int; abiertas int; entrada text; salida text; comida_ini text; comida_fin text;
BEGIN
 SELECT x.usuario_id,x.empresa_id INTO p FROM zx_identidad_privada.contexto_empresa(
 CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END) x
 WHERE x.empresa_id='allcalor-pruebas' AND lower(btrim(x.rol)) IN ('desarrollador','developer','dev')
 AND x.modulos->'inicio'='true'::jsonb AND x.modulos->'fichaje'='true'::jsonb AND x.modulos->'horas_extra'='true'::jsonb;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesion o permiso no valido' USING ERRCODE='42501';END IF;
 SELECT count(*) INTO n FROM public.horarios_usuario WHERE usuario_id=p.usuario_id::text AND activo=true;
 IF n=1 THEN
 SELECT * INTO h FROM public.horarios_usuario WHERE usuario_id=p.usuario_id::text AND activo=true;
 entrada:=coalesce(CASE WHEN h.entrada ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN left(h.entrada,5) END,CASE WHEN h.hora_entrada<time '24:00' THEN to_char(h.hora_entrada,'HH24:MI') END,CASE WHEN h.hora_inicio ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN left(h.hora_inicio,5) END);
 salida:=coalesce(CASE WHEN h.salida ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN left(h.salida,5) END,CASE WHEN h.hora_salida<time '24:00' THEN to_char(h.hora_salida,'HH24:MI') END,CASE WHEN h.hora_fin ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN left(h.hora_fin,5) END);
 comida_ini:=CASE WHEN h.inicio_comida<time '24:00' THEN to_char(h.inicio_comida,'HH24:MI') END;
 comida_fin:=CASE WHEN h.fin_comida<time '24:00' THEN to_char(h.fin_comida,'HH24:MI') END;
 END IF;
 lunes:=hoy-(extract(isodow FROM hoy)::int-1);
 viernes:=hoy-((extract(isodow FROM hoy)::int+2)%7);
 normales:=zx_rls_privado.parte_semanal_propio_v2(lunes);
 extras:=zx_rls_privado.extras_semana_propia_v2(viernes);
 SELECT count(*) INTO faltantes FROM generate_series(viernes,least(viernes+6,hoy),interval '1 day') d WHERE NOT EXISTS(SELECT 1 FROM public.jornadas j WHERE j.usuario_id=p.usuario_id::text AND j.empresa_id=p.empresa_id AND j.fecha=d::date);
 SELECT count(*) INTO abiertas FROM public.jornadas j WHERE j.usuario_id=p.usuario_id::text AND j.empresa_id=p.empresa_id AND j.estado IS DISTINCT FROM 'cerrada';
 RETURN jsonb_build_object('version',1,'modo','diagnostico','fecha',hoy,'leida_en',clock_timestamp(),'horario',jsonb_build_object('registros_activos',n,'entrada',entrada,'salida',salida,'inicio_comida',comida_ini,'fin_comida',comida_fin,'entrada_salida_configuradas',coalesce(entrada<salida,false),'comida_configurada',coalesce(entrada<comida_ini AND comida_ini<comida_fin AND comida_fin<salida,false)),
 'normales',jsonb_build_object('desde',lunes,'hasta',lunes+4,'horas_seg',normales->'ordinario_seg','marcas_prueba',normales->'firmadas','dias',(SELECT jsonb_agg(d-'firma_png'-'entrada'-'salida' ORDER BY d->>'fecha') FROM jsonb_array_elements(normales->'dias') d),'envio_permitido',false),
 'extras',jsonb_build_object('desde',viernes,'hasta',viernes+6,'jornadas',jsonb_array_length(extras->'jornadas'),'dias_sin_registros',faltantes,'envio_permitido',false),
 'jornadas_no_cerradas',abiertas,'sincronizacion_verificada',false,'calendario_completo_verificado',false,'avisos_permitidos',false,'motivos',jsonb_build_array('SIN_PRUEBA_DE_SINCRONIZACION','CALENDARIO_PENDIENTE','DOCUMENTOS_DE_PRUEBA'));
END $f$;
REVOKE ALL ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() TO authenticated;
CREATE FUNCTION public.zx_estado_avisos_pruebas_v1() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT zx_rls_privado.estado_avisos_pruebas_v1() $f$;
REVOKE ALL ON FUNCTION public.zx_estado_avisos_pruebas_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.zx_estado_avisos_pruebas_v1() TO authenticated;