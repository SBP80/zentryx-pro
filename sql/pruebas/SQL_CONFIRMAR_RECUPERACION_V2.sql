-- Confirmación candidata V2. Solo Pruebas, rol de importación existente.
-- El servidor debe verificar el JWT, la huella y la revisión antes de invocar.
CREATE FUNCTION zx_fichaje_privado.confirmar_recuperacion_v2(p_usuario uuid,p_copia jsonb,p_huella text,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $f$
DECLARE plan jsonb; j jsonb; u record; ci record; s public.jornadas%ROWTYPE; jid bigint; n int; seg int; obj int; ext int; falta int; mins int; imp numeric; v_ini timestamptz; v_fin timestamptz; d date;
BEGIN
 IF current_user<>'zx_fichaje_importacion_prueba' OR p_usuario IS NULL OR zx_fichaje_privado.identidad_importacion(p_usuario::text) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ZX_SESION_INVALIDA' USING ERRCODE='42501';END IF;
 IF current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'ZX_TRANSACCION_REQUERIDA' USING ERRCODE='22023';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('zx_importar:'||p_usuario::text,0)) THEN RAISE EXCEPTION 'ZX_IMPORTACION_EN_CURSO' USING ERRCODE='55P03';END IF;
 plan:=zx_fichaje_privado.plan_recuperacion_v2(p_usuario,p_copia);
 IF p_huella IS DISTINCT FROM plan->>'huella' OR p_revision IS DISTINCT FROM (plan->>'revision')::int THEN RAISE EXCEPTION 'ZX_CONFIRMACION_REQUERIDA' USING ERRCODE='22023';END IF;
 d:=(plan->>'fecha')::date;j:=p_copia->'jornadas'->0;
 SELECT id,usuario,nombre,empresa_id INTO STRICT u FROM public.usuarios WHERE id=p_usuario AND empresa_id='allcalor-pruebas' AND activo AND lower(estado)='activo' AND lower(rol) IN ('desarrollador','developer','dev');
 SELECT * INTO STRICT ci FROM zx_fichaje_privado.condiciones_importacion WHERE usuario_id=p_usuario AND empresa_id=u.empresa_id AND fecha=d AND revision=p_revision;
 s:=jsonb_populate_record(NULL::public.jornadas,ci.snapshot);
 v_ini:=(j->'eventos'->0->>'fecha')::timestamptz;v_fin:=(j->'eventos'->1->>'fecha')::timestamptz;
 seg:=(plan->>'segundos_trabajados')::int;obj:=(plan->>'segundos_objetivo')::int;ext:=(plan->>'segundos_extra')::int;falta:=greatest(0,obj-seg);mins:=(plan->>'minutos_extra')::int;imp:=(plan->>'importe')::numeric;
 INSERT INTO public.jornadas(usuario_id,usuario,nombre,empresa_id,estado,fecha,entrada,salida,created_at,operacion_id,segundos_objetivo,segundos_trabajados,segundos_descanso,segundos_comida,segundos_extra,segundos_faltantes,minutos_objetivo,minutos_trabajados,minutos_descanso,minutos_comida,minutos_extra,minutos_faltantes,horas_extra,minutos_justificados,es_festivo,config_origen,config_copiada_en,config_dia_semana,config_minutos_dia,config_horas_semana,config_hora_entrada,config_hora_salida,config_margen_entrada,config_margen_salida,config_descanso_max,config_comida_max,config_jornada_max_horas,config_es_dia_laborable,config_vacaciones_anuales,config_asuntos_propios_horas,config_precio_extra,config_precio_extra_festiva,config_precio_extra_nocturna,config_pais,config_comunidad,config_provincia,config_localidad,config_convenio)
 VALUES(u.id::text,u.usuario,u.nombre,u.empresa_id,'cerrada',d,v_ini,v_fin,v_ini,(j->>'id')::uuid,obj,seg,0,0,ext,falta,obj/60,seg/60,0,0,mins,falta/60,mins,0,false,'snapshot_jornada_v1',clock_timestamp(),s.config_dia_semana,s.config_minutos_dia,s.config_horas_semana,s.config_hora_entrada,s.config_hora_salida,s.config_margen_entrada,s.config_margen_salida,s.config_descanso_max,s.config_comida_max,s.config_jornada_max_horas,s.config_es_dia_laborable,s.config_vacaciones_anuales,s.config_asuntos_propios_horas,s.config_precio_extra,s.config_precio_extra_festiva,s.config_precio_extra_nocturna,s.config_pais,s.config_comunidad,s.config_provincia,s.config_localidad,s.config_convenio) RETURNING id INTO jid;
 INSERT INTO public.fichajes(usuario_id,usuario,nombre,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id)
 SELECT u.id::text,u.usuario,u.nombre,u.empresa_id,jid,e->>'tipo',(e->>'fecha')::timestamptz,(e->>'fecha')::timestamptz,(e->>'id')::uuid FROM jsonb_array_elements(j->'eventos') e;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>2 THEN RAISE EXCEPTION 'ZX_FICHAJES_INCOMPLETOS';END IF;
 IF mins>0 THEN
 INSERT INTO public.horas_extra_pro(usuario_id,usuario,nombre,empresa_id,jornada_id,fecha,tipo,minutos,horas_decimal,precio_hora,importe,estado)
 VALUES(u.id::text,u.usuario,u.nombre,u.empresa_id,jid::text,d,'normal',mins,round(mins::numeric/60,4),s.config_precio_extra,imp,'pendiente');
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'ZX_EXTRA_INCOMPLETA';END IF;
 END IF;
 RETURN (plan-'escritura_permitida')||jsonb_build_object('jornada_id',jid,'fichajes',2,'extra_registros',CASE WHEN mins>0 THEN 1 ELSE 0 END,'pendiente_commit',true);
END $f$;
REVOKE ALL ON FUNCTION zx_fichaje_privado.confirmar_recuperacion_v2(uuid,jsonb,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.confirmar_recuperacion_v2(uuid,jsonb,text,integer) TO zx_fichaje_importacion_prueba;