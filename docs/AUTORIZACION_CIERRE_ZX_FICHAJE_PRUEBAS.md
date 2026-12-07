# Autorización inactiva de cierre en Supabase Pruebas

Propuesta para **Zentryx PRO Pruebas**, referencia `vgjojudvojnhmnmmlhnz`, empresa `allcalor-pruebas`. Parte de la autorización de apertura registrada en la migración `20261207061312`. Reutiliza el autorizador de identidad y el cotejo privado de UUID. [Instalación de apertura verificada](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7473586114)

## Selección del rol

El inventario publicado y el repositorio identifican el rol histórico `zx_fichaje_cierre_prueba`, con permisos de Usuarios y Agenda además de las políticas de fichaje. El catálogo publicado carece de un segundo rol acreditado para el cierre transaccional. La propuesta crea `zx_fichaje_cierre_transaccional_prueba` con permisos propios y conserva las ACL, membresías y políticas históricas, incluidas las restricciones de empresa compartidas. [Instrucción de dirección técnica](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7494963475)

El preflight muestra los roles del piloto y los nombres que sugieren cierre, salida o liquidación, con atributos y membresías. También muestra las ACL y dependencias de los posibles roles de cierre. Si aparece un rol específico compatible, detener la creación y cotejar su reutilización antes de instalar. El SQL aborta si el nombre propuesto o el esquema privado ya existen.

## Revisión e instalación

1. Confirmar la referencia del proyecto en el conector de Supabase Pruebas. Ejecutar el [preflight de solo lectura](../sql/pendientes/SQL_PREFLIGHT_AUTORIZACION_CIERRE_PRUEBAS_V1.sql). Guardar el catálogo anterior de roles, ACL y políticas, incluidas las dependencias de Usuarios y Agenda.
2. Confirmar que el operador puede crear el rol aislado y gestionar las políticas de `jornadas`, `fichajes` y `horas_extra_pro`. Las tres tablas deben ser ordinarias, tener RLS activa y carecer de herencia. Comprobar la secuencia de `fichajes.id`, el índice UUID único, válido, inmediato y sin predicado de `fichajes.operacion_id` y el enlace generado `horas_extra_pro.jornada_id_num`. El script comprueba la ausencia de otra secuencia para `horas_extra_pro.id`.
3. Cotejar los permisos de las funciones instaladas. `contexto_empresa` y `cuenta` requieren que el operador pueda conceder `USAGE` y `EXECUTE`. Para `uuids_libres`, comprobar `puede_delegar_como_propietario = true`. El SQL concede `EXECUTE` desde el propietario restringido mediante una membresía temporal `SET` y comprueba la restauración exacta de membresías y ACL.
4. Si se autoriza el ensayo, usar el [SQL de instalación](../sql/pendientes/SQL_AUTORIZACION_CIERRE_INACTIVA_V1.sql) en una llamada y sesión únicas. Insertar `SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';` inmediatamente después de `BEGIN;` y sustituir la sentencia final por `ROLLBACK;`. Repetir el preflight y verificar la ausencia del rol y el esquema nuevos junto con la igualdad de las membresías, ACL y políticas anteriores. Ante un error, cerrar la transacción con `ROLLBACK;` y conservar el diagnóstico.
5. Con aprobación expresa y el ensayo conforme, aplicar el mismo script con el `COMMIT;` original. Repetir el preflight. El nuevo rol debe aparecer como `NOLOGIN NOINHERIT NOBYPASSRLS` y carecer de membresías efectivas. Verificar los permisos de columna, el acceso a la secuencia de fichajes y las políticas nuevas. Comparar el catálogo histórico con el inventario previo. El cotejo de UUID debe conservar el propietario y sus permisos previos, con solo un nuevo `EXECUTE` para el rol aislado y sin opción de concesión. Mantener `habilitar` en `false`.

## Alcance del cierre

El nuevo rol lee las filas de su cuenta y sesión en las tres tablas. Puede insertar una salida vinculada a su jornada abierta, actualizar su estado, salida y totales, e insertar la liquidación pendiente de esa jornada. El candidato exige este rol y comprueba el historial bajo RLS y el UUID. La restricción de empresa y cuenta se aplica mediante sus propias políticas, independientes de las restricciones históricas.

GitHub Actions ensaya la creación, el rollback, la conservación del catálogo y los accesos del rol histórico a Usuarios y Agenda. Reproduce el cierre con datos ficticios y comprueba que el rol aislado carece de esos accesos. También verifica la reversión de las tres escrituras ante un fallo durante el cierre.
