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
