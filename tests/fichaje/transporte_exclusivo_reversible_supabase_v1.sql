BEGIN ISOLATION LEVEL SERIALIZABLE;
DO $$DECLARE p record; f date:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date; j bigint; t timestamptz;BEGIN
 IF current_user<>'postgres' OR (SELECT count(*) FROM public.config_empresa WHERE empresa_id='allcalor-pruebas')<>1 OR (SELECT count(*) FROM public.jornadas)<>3 OR (SELECT count(*) FROM public.fichajes)<>6 OR EXISTS(SELECT 1 FROM public.jornadas WHERE fecha=f OR estado='abierta') OR to_regprocedure('zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)') IS NOT NULL OR pg_has_role(current_user,'zx_fichaje_escritura_prueba','SET') THEN RAISE EXCEPTION 'ZX entorno inesperado';END IF;
 SELECT u.id,u.empresa_id,u.usuario,u.nombre,l.auth_user_id,s.id AS sesion INTO STRICT p FROM zx_identidad_privada.vinculos l JOIN public.usuarios u ON u.id=l.usuario_id JOIN auth.sessions s ON s.user_id=l.auth_user_id WHERE u.empresa_id='allcalor-pruebas' AND (s.not_after IS NULL OR s.not_after>now()) ORDER BY s.created_at DESC LIMIT 1;
 PERFORM set_config('zx_test.claims',jsonb_build_object('sub',p.auth_user_id,'role','authenticated','session_id',p.sesion,'is_anonymous',false)::text,true);
 PERFORM set_config('zx_test.sesion',p.sesion::text,true);
 t:=f::timestamp AT TIME ZONE 'Europe/Madrid';
 PERFORM set_config('zx_test.entrada',t::text,true);
 INSERT INTO public.jornadas(usuario_id,empresa_id,usuario,nombre,estado,fecha,entrada,created_at,operacion_id,es_festivo,config_origen)
 VALUES(p.id::text,p.empresa_id,p.usuario,p.nombre,'abierta',f,t,t,'10000000-0000-4000-8000-000000000001',false,'snapshot_jornada_v1') RETURNING id INTO j;
 INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo,created_at,fecha,operacion_id,usuario,nombre)
 VALUES(p.id::text,p.empresa_id,j,'entrada',t,t,'10000000-0000-4000-8000-000000000002',p.usuario,p.nombre);
END$$;
DO $$BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='zx_fichaje_transporte_prueba') THEN RAISE EXCEPTION 'Rol existente';END IF;END$$;
CREATE ROLE zx_fichaje_transporte_prueba NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD NULL CONNECTION LIMIT 2;
GRANT zx_fichaje_escritura_prueba TO postgres WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
GRANT USAGE ON SCHEMA zx_fichaje_privado,zx_identidad_privada TO zx_fichaje_escritura_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fichaje_escritura_prueba;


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

-- CANDIDATO DE LABORATORIO: NO INSTALAR.
-- La función debe pertenecer al rol NOLOGIN zx_fichaje_escritura_prueba, nunca a postgres.
-- No otorga permisos a una cuenta real ni crea roles. El transporte y la asignación
-- de propietario se ensayan exclusivamente en la base efímera.
CREATE FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(
 p_sesion uuid,p_jornada uuid,p_operacion uuid,p_previo uuid,p_tipo text,p_instante timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
BEGIN
 IF current_user<>'zx_fichaje_escritura_prueba' OR current_setting('transaction_isolation')<>'serializable' THEN
  RAISE EXCEPTION 'ZX_ROL_O_TRANSACCION_INVALIDA' USING ERRCODE='42501';
 END IF;
 RETURN zx_fichaje_privado.registrar_pausa_candidata_v1(p_sesion,p_jornada,p_operacion,p_previo,p_tipo,p_instante);
END $f$;
REVOKE ALL ON FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
GRANT CREATE ON SCHEMA zx_fichaje_privado TO zx_fichaje_escritura_prueba;
ALTER FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) OWNER TO zx_fichaje_escritura_prueba;
REVOKE CREATE ON SCHEMA zx_fichaje_privado FROM zx_fichaje_escritura_prueba;
GRANT zx_fichaje_transporte_prueba TO postgres WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_fichaje_transporte_prueba;
SET LOCAL ROLE zx_fichaje_escritura_prueba;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_transporte_prueba;
RESET ROLE;
DO $$BEGIN
 IF NOT has_function_privilege('zx_fichaje_transporte_prueba','zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') OR has_function_privilege('zx_fichaje_transporte_prueba','zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') OR has_schema_privilege('zx_fichaje_escritura_prueba','zx_fichaje_privado','CREATE') OR pg_has_role('zx_fichaje_transporte_prueba','zx_fichaje_escritura_prueba','MEMBER') THEN RAISE EXCEPTION 'ZX permisos inesperados';END IF;
END$$;
DO $$DECLARE n int;BEGIN
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname IN ('public','auth','storage','zx_identidad_privada','zx_rls_privado','zx_fichaje_privado') AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege('zx_fichaje_transporte_prueba',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege('zx_fichaje_transporte_prueba',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'));
 IF n<>0 THEN RAISE EXCEPTION 'ZX transporte tiene % relaciones accesibles',n;END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zx_fichaje_transporte_prueba')) THEN RAISE EXCEPTION 'ZX membresias no admitidas';END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname LIKE 'zx_%' AND has_schema_privilege('zx_fichaje_transporte_prueba',n.oid,'USAGE') AND has_function_privilege('zx_fichaje_transporte_prueba',p.oid,'EXECUTE') AND p.oid<>'zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)'::regprocedure) THEN RAISE EXCEPTION 'ZX otras funciones privadas accesibles';END IF;
END$$;
SET LOCAL ROLE zx_fichaje_transporte_prueba;
SELECT set_config('request.jwt.claims',current_setting('zx_test.claims'),true) IS NOT NULL;
DO $t$DECLARE s uuid:=current_setting('zx_test.sesion')::uuid;j uuid:='10000000-0000-4000-8000-000000000001';a uuid:='10000000-0000-4000-8000-000000000002';b uuid:='10000000-0000-4000-8000-000000000003';c uuid:='10000000-0000-4000-8000-000000000004';d uuid:='10000000-0000-4000-8000-000000000005';e uuid:='10000000-0000-4000-8000-000000000006';t timestamptz:=current_setting('zx_test.entrada')::timestamptz;r jsonb;BEGIN
 BEGIN INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo) VALUES('fixture','allcalor-pruebas',1,'inicio_descanso');RAISE EXCEPTION 'escritura directa';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 second');RAISE EXCEPTION 'acceso interno';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(gen_random_uuid(),j,b,a,'inicio_descanso',t+interval '1 second');RAISE EXCEPTION 'sesion falsa';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,b,a,'fin_descanso',t+interval '1 second');RAISE EXCEPTION 'transicion incorrecta';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_TRANSICION_INVALIDA' THEN RAISE;END IF;END;
 r:=zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 second');
 IF r->>'repetido'<>'false' OR r->>'pendiente_commit'<>'true' THEN RAISE EXCEPTION 'escritura';END IF;
 r:=zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 second');
 IF r->>'repetido'<>'true' THEN RAISE EXCEPTION 'repeticion';END IF;
 PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,c,b,'fin_descanso',t+interval '3 seconds');
 PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,d,c,'inicio_comida',t+interval '4 seconds');
 PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,e,d,'fin_comida',t+interval '5 seconds');
 IF current_user<>'zx_fichaje_transporte_prueba' THEN RAISE EXCEPTION 'rol no restaurado';END IF;
END $t$;
RESET ROLE;
DO $$BEGIN IF (SELECT count(*) FROM public.fichajes WHERE jornada_id=(SELECT id FROM public.jornadas WHERE operacion_id='10000000-0000-4000-8000-000000000001'))<>5 THEN RAISE EXCEPTION 'duplicado';END IF;END$$;
SET LOCAL ROLE authenticated;
DO $$BEGIN BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'authenticated';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END$$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$BEGIN BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'anon';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END$$;
RESET ROLE;
ROLLBACK;
SELECT 'pasarela reversible correcta' AS resultado,(SELECT count(*) FROM public.jornadas) AS jornadas,(SELECT count(*) FROM public.fichajes) AS fichajes,NOT pg_has_role(current_user,'zx_fichaje_escritura_prueba','SET') AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='zx_fichaje_transporte_prueba') AS permisos_revertidos,to_regprocedure('zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)') IS NULL AS funcion_revertida;
