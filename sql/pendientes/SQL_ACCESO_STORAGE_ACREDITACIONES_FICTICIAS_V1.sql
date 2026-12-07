-- Preparado para revisión. El bucket privado se crea mediante Supabase Storage, en otra operación autorizada.
BEGIN;
-- SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';
-- SET LOCAL zx_fichaje.usuario_ficticio_id = '<uuid interno aprobado>';
-- SET LOCAL zx_fichaje.lector_acreditaciones_id = '<uuid Auth del lector>';
-- SET LOCAL zx_fichaje.publicador_acreditaciones_id = '<uuid Auth del publicador>';
-- SET LOCAL zx_fichaje.fecha_acreditacion = '<YYYY-MM-DD en Madrid>';
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '8s';

DO $acreditaciones$
DECLARE
  piloto uuid := nullif(current_setting('zx_fichaje.usuario_ficticio_id', true), '')::uuid;
  lector uuid := nullif(current_setting('zx_fichaje.lector_acreditaciones_id', true), '')::uuid;
  publicador uuid := nullif(current_setting('zx_fichaje.publicador_acreditaciones_id', true), '')::uuid;
  fecha date := nullif(current_setting('zx_fichaje.fecha_acreditacion', true), '')::date;
  bucket constant text := 'zx-fichaje-acreditaciones-pruebas';
  documento text;
  indice text;
BEGIN
  IF current_setting('zx_fichaje.proyecto_pruebas', true) IS DISTINCT FROM 'vgjojudvojnhmnmmlhnz'
    OR to_regclass('zx_fichaje_retos_prueba.retos') IS NULL
    OR row_security_active('public.config_empresa')
    OR (SELECT count(*) FROM public.config_empresa) <> 1
    OR NOT EXISTS (SELECT FROM public.config_empresa WHERE empresa_id = 'allcalor-pruebas') THEN
    RAISE EXCEPTION 'ZX destino exclusivo de Pruebas no acreditado';
  END IF;

  IF NOT EXISTS (SELECT FROM storage.buckets b WHERE b.id = bucket AND b.public IS FALSE)
    OR NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid = 'storage.objects'::regclass AND relrowsecurity)
    OR EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid = 'storage.objects'::regclass) THEN
    RAISE EXCEPTION 'ZX bucket privado o catálogo de políticas de Storage por revisar';
  END IF;
  IF EXISTS (SELECT FROM unnest(ARRAY['SELECT','INSERT','UPDATE']) p(permiso)
    WHERE NOT has_table_privilege('authenticated', 'storage.objects', p.permiso)) THEN
    RAISE EXCEPTION 'ZX permisos base de Storage por revisar';
  END IF;

  IF piloto IS NULL OR lector IS NULL OR publicador IS NULL OR lector = publicador OR fecha IS NULL OR NOT isfinite(fecha)
    OR NOT EXISTS (SELECT FROM public.usuarios u JOIN zx_identidad_privada.vinculos v ON v.usuario_id = u.id
      JOIN auth.users a ON a.id = v.auth_user_id WHERE u.id = piloto AND u.empresa_id = 'allcalor-pruebas'
        AND u.activo IS TRUE AND a.raw_app_meta_data @> '{"zx_piloto_ficticio":true}')
    OR EXISTS (SELECT FROM zx_identidad_privada.vinculos WHERE auth_user_id IN (lector, publicador))
    OR (SELECT count(*) FROM auth.users a WHERE a.is_anonymous IS FALSE AND a.email_confirmed_at IS NOT NULL
      AND ((a.id = lector AND a.raw_app_meta_data @> '{"zx_acreditaciones":"lector"}')
        OR (a.id = publicador AND a.raw_app_meta_data @> '{"zx_acreditaciones":"publicador"}'))) <> 2 THEN
    RAISE EXCEPTION 'ZX cuenta ficticia o identidades técnicas no acreditadas';
  END IF;

  documento := format('acreditaciones/%s/%s.json', piloto, to_char(fecha, 'YYYY-MM-DD'));
  indice := format('revocaciones/%s/%s.json', piloto, to_char(fecha, 'YYYY-MM-DD'));
  EXECUTE format('CREATE POLICY zx_acreditaciones_piloto_lectura ON storage.objects
    FOR SELECT TO authenticated USING (bucket_id = %L AND name IN (%L, %L) AND (SELECT auth.uid()) IN (%L::uuid, %L::uuid))',
    bucket, documento, indice, lector, publicador);
  EXECUTE format('CREATE POLICY zx_acreditaciones_piloto_publicar ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = %L AND name IN (%L, %L) AND (SELECT auth.uid()) = %L::uuid)',
    bucket, documento, indice, publicador);
  EXECUTE format('CREATE POLICY zx_acreditaciones_piloto_actualizar ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id = %L AND name IN (%L, %L) AND (SELECT auth.uid()) = %L::uuid)
    WITH CHECK (bucket_id = %L AND name IN (%L, %L) AND (SELECT auth.uid()) = %L::uuid)',
    bucket, documento, indice, publicador, bucket, documento, indice, publicador);
END $acreditaciones$;

-- Solo en ensayo. Una instalación posterior requiere autorización expresa y COMMIT.
ROLLBACK;
