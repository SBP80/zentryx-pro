-- Diagnóstico de avisos V1, solo Pruebas. No envía ni acredita sincronización.
CREATE OR REPLACE FUNCTION zx_rls_privado.estado_avisos_pruebas_v1()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $f$
DECLARE p record; h public.horarios_usuario%ROWTYPE; n int; hoy date:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date; lunes date; viernes date; normales jsonb; extras jsonb; faltantes int; abiertas int; entrada text; salida text; comida_ini text; comida_fin text; calendario_ok boolean:=false; festivo_hoy boolean:=NULL; dia_aus date; ci zx_fichaje_privado.condiciones_importacion%ROWTYPE; hist_j public.jornadas%ROWTYPE; ne int; ev json; copia json; canon text; cotejo jsonb; estado_aus text; dias_aus jsonb:='[]';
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

 -- Referencia oficial limitada a Madrid y Alcala de Henares, ejercicio 2026.
 -- 12 festivos regionales/nacionales + 2 locales, Decreto 75/2025 y resolucion 02/12/2025.
 -- Fuente: https://www.comunidad.madrid/empleo/calendario-laboral-comunidad-madrid-municipios
 IF n=1 AND h.anio=2026 AND h.pais='España' AND h.comunidad='Madrid' AND h.provincia='Madrid' AND h.localidad='Alcalá de Henares'
 AND extract(year FROM hoy)=2026 AND extract(year FROM lunes)=2026 AND extract(year FROM lunes+4)=2026 AND extract(year FROM viernes)=2026 AND extract(year FROM viernes+6)=2026 THEN
 WITH esperado(fecha,tipo) AS (
  VALUES (date '2026-01-01','nacional'),(date '2026-01-06','nacional'),(date '2026-04-02','nacional'),(date '2026-04-03','nacional'),
  (date '2026-05-01','nacional'),(date '2026-05-02','autonomico'),(date '2026-08-06','local'),(date '2026-08-15','nacional'),
  (date '2026-10-09','local'),(date '2026-10-12','nacional'),(date '2026-11-02','nacional'),(date '2026-12-07','nacional'),
  (date '2026-12-08','nacional'),(date '2026-12-25','nacional')
 ), actual AS (
  SELECT f.* FROM public.festivos f WHERE (f.empresa_id=p.empresa_id OR f.empresa_id IS NULL) AND (f.anio=2026 OR f.fecha BETWEEN date '2026-01-01' AND date '2026-12-31')
 ), valido AS (
  SELECT a.fecha,a.tipo FROM actual a WHERE a.anio=2026 AND a.verificado IS TRUE AND a.computa_extra IS TRUE AND a.origen='oficial'
  AND a.pais='España' AND a.tipo=a.ambito AND nullif(btrim(a.fuente_url),'') IS NOT NULL AND (
   (a.tipo='nacional' AND coalesce(a.comunidad,'')='' AND coalesce(a.provincia,'')='' AND coalesce(a.localidad,'')='')
   OR (a.tipo='autonomico' AND a.comunidad='Madrid' AND coalesce(a.provincia,'')='' AND coalesce(a.localidad,'')='')
   OR (a.tipo='local' AND a.comunidad='Madrid' AND a.provincia='Madrid' AND a.localidad='Alcalá de Henares'))
 )
 SELECT (SELECT count(*) FROM actual)=14 AND (SELECT count(*) FROM valido)=14
 AND NOT EXISTS(SELECT * FROM esperado EXCEPT ALL SELECT * FROM valido)
 AND NOT EXISTS(SELECT * FROM valido EXCEPT ALL SELECT * FROM esperado) INTO calendario_ok;
 IF calendario_ok THEN
  SELECT EXISTS(SELECT 1 FROM public.festivos f WHERE (f.empresa_id=p.empresa_id OR f.empresa_id IS NULL) AND f.fecha=hoy) INTO festivo_hoy;
 END IF;
 END IF;

 -- Evidencia histórica de importación; nunca acredita ausencias actuales.
 FOR dia_aus IN SELECT DISTINCT x::date FROM (
   SELECT generate_series(lunes,lunes+4,interval '1 day') AS x
   UNION ALL SELECT generate_series(viernes,viernes+6,interval '1 day') AS x
 ) fechas ORDER BY 1 LOOP
  estado_aus:='pendiente';
  IF dia_aus>hoy THEN estado_aus:='futuro';
  ELSIF dia_aus<hoy AND dia_aus BETWEEN date '2026-11-30' AND date '2026-12-03' THEN
   SELECT * INTO ci FROM zx_fichaje_privado.condiciones_importacion c WHERE c.usuario_id=p.usuario_id AND c.empresa_id=p.empresa_id AND c.fecha=dia_aus ORDER BY c.revision DESC LIMIT 1;
   IF FOUND AND ci.verificado IS TRUE AND ci.sin_ausencias IS TRUE AND ci.festivo IS FALSE AND ci.verificado_en<=clock_timestamp()
      AND (SELECT count(*) FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND x.fecha=dia_aus)=1 THEN
    SELECT x.* INTO hist_j FROM public.jornadas x WHERE x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id AND x.fecha=dia_aus;
    IF hist_j.estado='cerrada' AND hist_j.operacion_id IS NOT NULL AND hist_j.es_festivo IS FALSE AND hist_j.tipo_ausencia IS NULL AND hist_j.solicitud_id IS NULL AND hist_j.minutos_justificados=0 THEN
     SELECT count(*),json_agg(json_build_object('id',x.operacion_id,'tipo',x.tipo,'fecha',to_char(x.created_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY x.created_at,x.id) INTO ne,ev
       FROM public.fichajes x WHERE x.jornada_id=hist_j.id AND x.usuario_id=p.usuario_id::text AND x.empresa_id=p.empresa_id;
     IF ne=2 AND (ev->0->>'tipo')='entrada' AND (ev->1->>'tipo')='salida' AND (ev->0->>'id') IS NOT NULL AND (ev->1->>'id') IS NOT NULL THEN
      copia:=json_build_object('id',hist_j.operacion_id,'fecha',dia_aus,'festivo',false,'eventos',ev);
      canon:=replace(json_build_object('version',1,'zona','Europe/Madrid','origen','zx_fichaje_local_provisional','fecha',dia_aus,'jornadas',json_build_array(copia))::text,' ','');
      IF substring(ci.evidencia from 'ZX_SHA256_DIA_V1=([a-f0-9]{64})')=encode(sha256(convert_to(canon,'UTF8')),'hex') THEN
       BEGIN
        cotejo:=zx_rls_privado.cotejo_jornada_pruebas_v1(copia::jsonb);
        IF cotejo->>'estado'='coincide' THEN estado_aus:='sin_ausencias_confirmadas_importacion';END IF;
       EXCEPTION WHEN invalid_parameter_value THEN estado_aus:='pendiente';
       END;
      END IF;
     END IF;
    END IF;
   END IF;
  END IF;
  dias_aus:=dias_aus||jsonb_build_array(jsonb_build_object('fecha',dia_aus,'estado',estado_aus));
 END LOOP;
 normales:=zx_rls_privado.parte_semanal_propio_v2(lunes);
 extras:=zx_rls_privado.extras_semana_propia_v2(viernes);
 SELECT count(*) INTO faltantes FROM generate_series(viernes,least(viernes+6,hoy),interval '1 day') d WHERE NOT EXISTS(SELECT 1 FROM public.jornadas j WHERE j.usuario_id=p.usuario_id::text AND j.empresa_id=p.empresa_id AND j.fecha=d::date);
 SELECT count(*) INTO abiertas FROM public.jornadas j WHERE j.usuario_id=p.usuario_id::text AND j.empresa_id=p.empresa_id AND j.estado IS DISTINCT FROM 'cerrada';
 RETURN jsonb_build_object('version',1,'modo','diagnostico','fecha',hoy,'leida_en',clock_timestamp(),'horario',jsonb_build_object('registros_activos',n,'entrada',entrada,'salida',salida,'inicio_comida',comida_ini,'fin_comida',comida_fin,'entrada_salida_configuradas',coalesce(entrada<salida,false),'comida_configurada',coalesce(entrada<comida_ini AND comida_ini<comida_fin AND comida_fin<salida,false)),
 'normales',jsonb_build_object('desde',lunes,'hasta',lunes+4,'horas_seg',normales->'ordinario_seg','marcas_prueba',normales->'firmadas','dias',(SELECT jsonb_agg(d-'firma_png'-'entrada'-'salida' ORDER BY d->>'fecha') FROM jsonb_array_elements(normales->'dias') d),'envio_permitido',false),
 'extras',jsonb_build_object('desde',viernes,'hasta',viernes+6,'jornadas',jsonb_array_length(extras->'jornadas'),'dias_sin_registros',faltantes,'envio_permitido',false),
 'jornadas_no_cerradas',abiertas,'sincronizacion_verificada',false,'calendario_completo_verificado',calendario_ok,'calendario_oficial',jsonb_build_object('anio',2026,'festivo_hoy',festivo_hoy,'verificado',calendario_ok),'ausencias_verificadas',false,'ausencias_historicas',dias_aus,'avisos_permitidos',false,'motivos',jsonb_build_array('SIN_PRUEBA_DE_SINCRONIZACION','AUSENCIAS_PENDIENTES','DOCUMENTOS_DE_PRUEBA')||CASE WHEN calendario_ok THEN '[]'::jsonb ELSE jsonb_build_array('CALENDARIO_PENDIENTE') END);
END $f$;