GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL ROLE zx_fichaje_escritura_prueba;
SELECT set_config('zx_fixture.sesion','10000000-0000-4000-8000-000000000091',true);
DO $t$DECLARE s uuid:='10000000-0000-4000-8000-000000000091';j uuid:='10000000-0000-4000-8000-000000000001';a uuid:='10000000-0000-4000-8000-000000000002';b uuid:='10000000-0000-4000-8000-000000000003';c uuid:='10000000-0000-4000-8000-000000000004';d uuid:='10000000-0000-4000-8000-000000000005';e uuid:='10000000-0000-4000-8000-000000000006';t timestamptz; r jsonb;BEGIN
 SELECT entrada INTO t FROM public.jornadas WHERE operacion_id=j;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'fin_descanso',t+interval '1 millisecond');RAISE EXCEPTION 'transicion aceptada';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_TRANSICION_INVALIDA' THEN RAISE;END IF;END;
 r:=zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 millisecond');IF r->>'repetido'<>'false' OR r->>'pendiente_commit'<>'true' THEN RAISE EXCEPTION 'inicio';END IF;
 r:=zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '1 millisecond');IF r->>'repetido'<>'true' THEN RAISE EXCEPTION 'repetido';END IF;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t+interval '2 milliseconds');RAISE EXCEPTION 'conflicto aceptado';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_CONFLICTO_OPERACION' THEN RAISE;END IF;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,c,a,'fin_descanso',t+interval '3 milliseconds');RAISE EXCEPTION 'previo aceptado';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_CONFLICTO_OPERACION' THEN RAISE;END IF;END;
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,c,b,'fin_descanso',t+interval '3 milliseconds');
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,d,c,'inicio_comida',t+interval '4 milliseconds');
 PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,e,d,'fin_comida',t+interval '5 milliseconds');
 IF (SELECT count(*) FROM public.fichajes WHERE jornada_id=(SELECT id FROM public.jornadas WHERE operacion_id=j))<>5 THEN RAISE EXCEPTION 'duplicado';END IF;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,gen_random_uuid(),e,'salida',t+interval '6 milliseconds');RAISE EXCEPTION 'salida';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_MOVIMIENTO_INVALIDO' THEN RAISE;END IF;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(gen_random_uuid(),j,gen_random_uuid(),e,'inicio_comida',t+interval '6 milliseconds');RAISE EXCEPTION 'sesion';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,'10000000-0000-4000-8000-000000000011',gen_random_uuid(),'10000000-0000-4000-8000-000000000012','inicio_comida',t+interval '6 milliseconds');RAISE EXCEPTION 'otra cuenta';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_JORNADA_NO_DISPONIBLE' THEN RAISE;END IF;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,gen_random_uuid(),e,'inicio_comida',clock_timestamp()+interval '1 hour');RAISE EXCEPTION 'futuro';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_MOVIMIENTO_INVALIDO' THEN RAISE;END IF;END;
END $t$;
COMMIT;
\echo OK pausas, transiciones, duplicados, conflictos, sesion, cuenta y futuro
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL ROLE zx_fichaje_escritura_prueba;
SELECT set_config('zx_fixture.sesion','10000000-0000-4000-8000-000000000091',true);
DO $$DECLARE r jsonb; t timestamptz;BEGIN
 SELECT entrada INTO t FROM public.jornadas WHERE id=1;
 r:=zx_fichaje_privado.registrar_pausa_candidata_v1('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','inicio_descanso',t+interval '1 millisecond');
 IF r->>'repetido'<>'true' OR (SELECT count(*) FROM public.fichajes WHERE jornada_id=1)<>5 THEN RAISE EXCEPTION 'reintento posterior';END IF;
END$$;
COMMIT;
\echo OK reintento tras commit
SET ROLE authenticated;
DO $$BEGIN BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'acceso directo';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END$$;
RESET ROLE;
\echo OK navegador sin permiso
