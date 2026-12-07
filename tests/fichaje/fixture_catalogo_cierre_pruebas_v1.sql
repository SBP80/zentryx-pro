-- Solo base efímera. Reemplaza el catálogo del candidato antiguo por el inventario de Pruebas.
-- El rol simulado de los ensayos antiguos se retira para comprobar su creación por el DDL.
DROP OWNED BY zx_fichaje_cierre_transaccional_prueba;
DROP ROLE zx_fichaje_cierre_transaccional_prueba;
CREATE ROLE zx_fichaje_cierre_prueba NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE TABLE public.agenda_eventos (empresa_id text NOT NULL, origen text NOT NULL);
ALTER TABLE public.agenda_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenda_eventos OWNER TO zx_fixture_instalador;
ALTER TABLE public.horas_extra_pro OWNER TO zx_fixture_instalador;
ALTER TABLE public.horas_extra_pro ADD COLUMN observacion text;
ALTER TABLE public.jornadas ADD COLUMN km_entrada numeric, ADD COLUMN km_salida numeric,
  ADD COLUMN vehiculo_id text, ADD COLUMN vehiculo_matricula text;

GRANT zx_fichaje_cierre_prueba TO supabase_admin WITH ADMIN TRUE, SET FALSE, INHERIT FALSE;
SET ROLE supabase_admin;
GRANT zx_fichaje_cierre_prueba TO zx_fixture_instalador
  WITH ADMIN TRUE, SET FALSE, INHERIT FALSE GRANTED BY supabase_admin;
RESET ROLE;

SET ROLE zx_fixture_instalador;
GRANT SELECT ON public.jornadas, public.fichajes, public.horas_extra_pro TO zx_fichaje_cierre_prueba;
GRANT INSERT, DELETE ON public.horas_extra_pro TO zx_fichaje_cierre_prueba;
GRANT UPDATE (horas_decimal, importe, minutos, observacion, precio_hora, tipo) ON public.horas_extra_pro TO zx_fichaje_cierre_prueba;
-- La revisión de catálogo da el recuento de columnas de cierre, además de las cuatro de vehículo.
GRANT UPDATE (estado, salida, segundos_trabajados, segundos_descanso, segundos_comida, segundos_objetivo,
  segundos_extra, segundos_faltantes, minutos_trabajados, minutos_descanso, minutos_comida, minutos_extra,
  minutos_faltantes, horas_extra, km_entrada, km_salida, vehiculo_id, vehiculo_matricula) ON public.jornadas TO zx_fichaje_cierre_prueba;

-- Las políticas compartidas usan los roles de esta base de ensayo.
CREATE POLICY zx_fichajes_ambito_pruebas_v1001 ON public.fichajes AS RESTRICTIVE
  FOR ALL TO zx_fichaje_cierre_prueba, zx_fichaje_escritura_prueba USING (empresa_id = 'allcalor-pruebas');
CREATE POLICY zx_jornadas_ambito_pruebas_v1001 ON public.jornadas AS RESTRICTIVE
  FOR ALL TO zx_fichaje_cierre_prueba, zx_fichaje_escritura_prueba USING (empresa_id = 'allcalor-pruebas');
CREATE POLICY zx_extra_ambito_pruebas_v1001 ON public.horas_extra_pro AS RESTRICTIVE
  FOR ALL TO zx_fichaje_cierre_prueba, authenticated
  USING (empresa_id = 'allcalor-pruebas') WITH CHECK (empresa_id = 'allcalor-pruebas');
GRANT SELECT (estado) ON public.horas_extra_pro TO authenticated;
CREATE POLICY fixture_extra_lectura ON public.horas_extra_pro FOR SELECT TO authenticated USING (true);

CREATE POLICY zx_cierre_fichajes_prueba ON public.fichajes FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_jornadas_prueba ON public.jornadas FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_jornadas_update_prueba ON public.jornadas FOR UPDATE TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_extra_prueba ON public.horas_extra_pro FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_extra_insert_prueba ON public.horas_extra_pro FOR INSERT TO zx_fichaje_cierre_prueba WITH CHECK (true);
CREATE POLICY zx_cierre_extra_update_prueba ON public.horas_extra_pro FOR UPDATE TO zx_fichaje_cierre_prueba USING (true);
CREATE POLICY zx_cierre_extra_delete_prueba ON public.horas_extra_pro FOR DELETE TO zx_fichaje_cierre_prueba USING (true);

GRANT SELECT (id, empresa_id, activo, estado) ON public.usuarios TO zx_fichaje_cierre_prueba;
CREATE POLICY zx_cierre_usuarios_prueba ON public.usuarios FOR SELECT TO zx_fichaje_cierre_prueba USING (true);
GRANT SELECT, INSERT ON public.agenda_eventos TO zx_fichaje_cierre_prueba;
CREATE POLICY zx_cierre_agenda_prueba ON public.agenda_eventos FOR SELECT TO zx_fichaje_cierre_prueba
  USING (empresa_id = 'allcalor-pruebas');
CREATE POLICY zx_cierre_agenda_insert_prueba ON public.agenda_eventos FOR INSERT TO zx_fichaje_cierre_prueba
  WITH CHECK (origen = 'fichaje_extra' AND empresa_id = 'allcalor-pruebas');
RESET ROLE;
