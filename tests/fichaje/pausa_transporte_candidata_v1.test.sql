-- Solo CI: roles y cuenta ficticios. No ejecutar en Supabase.
CREATE ROLE zx_transporte_fixture NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_fichaje_escritura_prueba;
ALTER FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) OWNER TO zx_fichaje_escritura_prueba;
GRANT USAGE ON SCHEMA zx_fichaje_privado TO zx_transporte_fixture;
GRANT EXECUTE ON FUNCTION zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz) TO zx_transporte_fixture;
DO $$BEGIN
 IF has_table_privilege('zx_transporte_fixture','public.fichajes','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('zx_transporte_fixture','public.jornadas','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'acceso a tablas';END IF;
 IF has_function_privilege('zx_transporte_fixture','zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') OR has_function_privilege('zx_transporte_fixture','zx_identidad_privada.contexto_empresa(uuid)','EXECUTE') THEN RAISE EXCEPTION 'acceso interno';END IF;
 IF pg_has_role('zx_transporte_fixture','zx_fichaje_escritura_prueba','MEMBER') OR (SELECT rolbypassrls OR rolcanlogin OR rolsuper FROM pg_roles WHERE rolname='zx_fichaje_escritura_prueba') THEN RAISE EXCEPTION 'rol propietario excesivo';END IF;
END$$;
\echo OK 1 transporte sin privilegios de tablas, contexto o membresia
SET ROLE authenticated;
DO $$BEGIN
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'acceso directo';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
RESET ROLE;
SET ROLE anon;
DO $$BEGIN
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'anon';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
RESET ROLE;
\echo OK 2 anon y authenticated rechazados
BEGIN;
SET LOCAL ROLE zx_transporte_fixture;
DO $$BEGIN
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(NULL,NULL,NULL,NULL,NULL,NULL);RAISE EXCEPTION 'aislamiento';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ZX_ROL_O_TRANSACCION_INVALIDA' THEN RAISE;END IF;END;
END$$;
ROLLBACK;
\echo OK 3 exige transaccion serializable
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT set_config('zx_fixture.entrada',(SELECT entrada::text FROM public.jornadas WHERE id=1),true);
SET LOCAL ROLE zx_transporte_fixture;
SELECT set_config('zx_fixture.sesion','10000000-0000-4000-8000-000000000091',true);
DO $$DECLARE s uuid:='10000000-0000-4000-8000-000000000091';j uuid:='10000000-0000-4000-8000-000000000001';a uuid:='10000000-0000-4000-8000-000000000002';b uuid:='10000000-0000-4000-8000-000000000003';t timestamptz:=current_setting('zx_fixture.entrada')::timestamptz+interval '1 millisecond';r jsonb;BEGIN
 BEGIN PERFORM count(*) FROM public.fichajes;RAISE EXCEPTION 'lectura directa';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN INSERT INTO public.fichajes(usuario_id,empresa_id,jornada_id,tipo) VALUES('fixture','allcalor-pruebas',1,'inicio_descanso');RAISE EXCEPTION 'escritura directa';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.registrar_pausa_candidata_v1(s,j,b,a,'inicio_descanso',t);RAISE EXCEPTION 'funcion interna accesible';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(gen_random_uuid(),j,b,a,'inicio_descanso',t);RAISE EXCEPTION 'sesion falsa';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM zx_fichaje_privado.pausa_transporte_candidata_v1(s,'10000000-0000-4000-8000-000000000011',b,'10000000-0000-4000-8000-000000000012','inicio_descanso',t);RAISE EXCEPTION 'cuenta ajena';EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'ZX_JORNADA_NO_DISPONIBLE' THEN RAISE;END IF;END;
 r:=zx_fichaje_privado.pausa_transporte_candidata_v1(s,j,b,a,'inicio_descanso',t);
 IF r->>'repetido'<>'false' OR r->>'pendiente_commit'<>'true' THEN RAISE EXCEPTION 'resultado';END IF;
END$$;
COMMIT;
\echo OK 4 escritura por pasarela, aislamiento y autorizacion simulada
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT set_config('zx_fixture.entrada',(SELECT entrada::text FROM public.jornadas WHERE id=1),true);
SET LOCAL ROLE zx_transporte_fixture;
SELECT set_config('zx_fixture.sesion','10000000-0000-4000-8000-000000000091',true);
DO $$DECLARE r jsonb;BEGIN
 r:=zx_fichaje_privado.pausa_transporte_candidata_v1('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','inicio_descanso',current_setting('zx_fixture.entrada')::timestamptz+interval '1 millisecond');
 IF r->>'repetido'<>'true' THEN RAISE EXCEPTION 'reintento incorrecto';END IF;
END$$;
COMMIT;
DO $$BEGIN
 IF (SELECT count(*) FROM public.fichajes WHERE jornada_id=1)<>2 OR (SELECT count(*) FROM public.fichajes WHERE jornada_id=2)<>1 THEN RAISE EXCEPTION 'filas inesperadas';END IF;
END$$;
\echo OK 5 reintento tras commit sin duplicados
