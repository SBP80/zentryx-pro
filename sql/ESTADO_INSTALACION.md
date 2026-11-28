# Estado de instalación de los SQL de informes y avisos

## Aplicado en Zentryx PRO (producción)

- SQL_AVISOS_PROGRAMADOS_V1: aplicado correctamente mediante Supabase.
- Migración registrada: `20261127232830 / sql_avisos_programados_v1`.
- Fuente exacta: `sql/pendientes/SQL_AVISOS_PROGRAMADOS_V1.sql`, blob `720f8a58df023fa574b46271fb1caf6bab219995`.
- No ejecutar otra vez. El archivo fuente permanece intacto para las pruebas de PostgreSQL.
- Verificación posterior: esquema privado creado; RLS activa en ambas tablas; acceso de anon y authenticated denegado; service_role autorizado; cero filas en preferencias y registro; cero empresas habilitadas; cuatro trabajadores activos sin cambios.
- La aplicación de producción sigue en V3654. No hay envío automático activado.

## Segundo SQL aplicado en producción

- SQL_SUSCRIPCIONES_AVISOS_V1: aplicado correctamente mediante Supabase.
- Migración registrada: `20261127233310 / sql_suscripciones_avisos_v1`.
- Fuente exacta: `sql/pendientes/SQL_SUSCRIPCIONES_AVISOS_V1.sql`, blob `aa7db99e19d0ab1202b0dd2fa1f2bef062f9f21f`.
- No ejecutar otra vez. Fuente conservada para las pruebas de PostgreSQL.
- Verificación posterior: RLS activa; anon y authenticated sin acceso; service_role autorizado a consultar y actualizar estado, sin reasignar propietario; cero suscripciones nuevas y activas; 23 registros preexistentes en public.usuarios_dispositivos, cuatro trabajadores activos, cero avisos y cero cuentas Auth. Sin envío automático.

## Aún no aplicado en producción (según última comprobación)

- SQL_ARCHIVO_INFORMES_V1.

No activar avisos ni vincular cuentas reales sin comprobar la autorización y los permisos del sistema actual.

## Actualización del registro de avisos V2

- SQL_AVISOS_DOBLE_V2: aplicado correctamente en Supabase.
- Migración registrada: `20261128080154 / sql_avisos_doble_v2`.
- Fuente exacta: `sql/pendientes/SQL_AVISOS_DOBLE_V2.sql`, blob `fed230452327ddc1d3c5948dce341ff3ac6b0bec`.
- No ejecutar otra vez. Pruebas SQL aisladas V1 y V2 superadas (GitHub Actions 46123840793).
- Verificación: clave primaria con intento, 1 por defecto, intento 2 solo para fichajes, funciones V1 conservadas, permisos de servidor y clientes comprobados, cero reservas y cero empresas habilitadas.
- Producción V3677 sin cambios. No hay envío automático activado. Pendiente conectar el motor V2 al almacén y al programador.
