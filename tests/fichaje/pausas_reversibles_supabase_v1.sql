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

-- Insertar aquí el contenido de SQL_PAUSAS_CANDIDATA_PRUEBAS_V1.sql antes de ejecutar el ensayo completo en una única transacción.

GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
SET LOCAL ROLE zx_fichaje_escritura_prueba;
SELECT set_config('request.jwt.claims',current_setting('zx_test.claims'),true) IS NOT NULL;
DO $t$DECLARE s uuid:=current_setting('zx_test.sesion')::uuid;j uuid:='10000000-0000-4000-8000-000000000001';a uuid:='10000000-0000-4000-8000-000000000002';b uuid:='10000000-0000-4000-8000-000000000003';c uuid:='10000000-0000-4000-8000-000000000004';d uuid:='10000000-0000-4000-8000-000000000005';e uuid:='10000000-0000-4000-8000-000000000006';t timestamptz:=current_setting('zx_test.entrada')::timestamptz; r jsonb;BEGIN
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'fin_descanso',t+interval '1 second');RAISE EXCEPTION 'transicion aceptada';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_TRANSICION_INVALIDA' THEN RAISE;END IF;END;
 r:=zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 second');IF r->>'repetido'<>'false' OR r->>'pendiente_commit'<>'true' THEN RAISE EXCEPTION 'inicio';END IF;
 r:=zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 second');IF r->>'repetido'<>'true' THEN RAISE EXCEPTION 'repetido';END IF;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '2 seconds');RAISE EXCEPTION 'conflicto aceptado';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_CONFLICTO_OPERACION' THEN RAISE;END IF;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,c,a,'fin_descanso',t+interval '3 seconds');RAISE EXCEPTION 'previo aceptado';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_CONFLICTO_OPERACION' THEN RAISE;END IF;END;
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,c,b,'fin_descanso',t+interval '3 seconds');
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,d,c,'inicio_comida',t+interval '4 seconds');
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,e,d,'fin_comida',t+interval '5 seconds');
 IF (SELECT count(*) FROM public.fichajes WHERE jornada_id=(SELECT id FROM public.jornadas WHERE operacion_id=j))<>5 THEN RAISE EXCEPTION 'duplicado';END IF;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,gen_random_uuid(),e,'salida',t+interval '6 seconds');RAISE EXCEPTION 'salida';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_MOVIMIENTO_INVALIDO' THEN RAISE;END IF;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(gen_random_uuid(),j,gen_random_uuid(),e,'inicio_comida',t+interval '6 seconds');RAISE EXCEPTION 'sesion';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$BEGIN BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'acceso directo';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END$$;
RESET ROLE;
ROLLBACK;
SELECT '10 comprobaciones correctas' AS resultado,(SELECT count(*) FROM public.jornadas) AS jornadas,(SELECT count(*) FROM public.fichajes) AS fichajes,NOT pg_has_role(current_user,'zx_fichaje_escritura_prueba','SET') AS permisos_revertidos,to_regprocedure('zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)') IS NULL AS funcion_revertida;
