# Estado de instalación de los SQL de informes y avisos

## Aplicado en Zentryx PRO (producción)

- SQL_AVISOS_PROGRAMADOS_V1: aplicado correctamente mediante Supabase.
- Migración registrada: `20261127232830 / sql_avisos_programados_v1`.
- Fuente exacta: `sql/pendientes/SQL_AVISOS_PROGRAMADOS_V1.sql`, blob `720f8a58df023fa574b46271fb1caf6bab219995`.
- No ejecutar otra vez. El archivo fuente permanece intacto para las pruebas de PostgreSQL.
- Verificación posterior: esquema privado creado; RLS activa en ambas tablas; acceso de anon y authenticated denegado; service_role autorizado; cero filas en preferencias y registro; cero empresas habilitadas; cuatro trabajadores activos sin cambios.
- La aplicación de producción sigue en V3654. No hay envío automático activado.

## Aún no aplicados en producción (comprobado en esta sesión)

- SQL_SUSCRIPCIONES_AVISOS_V1.
- SQL_ARCHIVO_INFORMES_V1.

No activar avisos ni vincular cuentas reales sin comprobar la autorización y los permisos del sistema actual.
