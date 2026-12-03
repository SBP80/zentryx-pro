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
GRANT zx_fichaje_escritura_prueba TO postgres WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
GRANT USAGE ON SCHEMA zx_fichaje_privado,zx_identidad_privada TO zx_fichaje_escritura_prueba;
GRANT EXECUTE ON FUNCTION zx_identidad_privada.contexto_empresa(uuid) TO zx_fichaje_escritura_prueba;


-- Cargar aquí ambos candidatos SQL_PAUSAS_CANDIDATA_PRUEBAS_V1.sql y SQL_PAUSA_TRANSPORTE_CANDIDATA_V1.sql en la misma transacción.

GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
GRANT CREATE ON SCHEMA zx_fichaje_privado TO zx_fichaje_escritura_prueba;
ALTER FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) OWNER TO zx_fichaje_escritura_prueba;
REVOKE CREATE ON SCHEMA zx_fichaje_privado FROM zx_fichaje_escritura_prueba;
GRANT zx_fichaje_prueba TO postgres WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_fichaje_prueba;
SET LOCAL ROLE zx_fichaje_escritura_prueba;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_prueba;
RESET ROLE;
DO $$BEGIN
 IF NOT has_function_privilege('zx_fichaje_prueba','zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') OR has_function_privilege('zx_fichaje_prueba','zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') OR has_schema_privilege('zx_fichaje_escritura_prueba','zx_fichaje_privado','CREATE') OR pg_has_role('zx_fichaje_prueba','zx_fichaje_escritura_prueba','MEMBER') THEN RAISE EXCEPTION 'ZX permisos inesperados';END IF;
END$$;
SET LOCAL ROLE zx_fichaje_prueba;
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
 IF current_user<>'zx_fichaje_prueba' THEN RAISE EXCEPTION 'rol no restaurado';END IF;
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
SELECT 'pasarela reversible correcta' AS resultado,(SELECT count(*) FROM public.jornadas) AS jornadas,(SELECT count(*) FROM public.fichajes) AS fichajes,NOT pg_has_role(current_user,'zx_fichaje_escritura_prueba','SET') AND NOT pg_has_role(current_user,'zx_fichaje_prueba','SET') AS permisos_revertidos,to_regprocedure('zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)') IS NULL AS funcion_revertida;
