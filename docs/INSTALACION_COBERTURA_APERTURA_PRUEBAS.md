# Instalación de la lectura de cobertura de apertura en Supabase Pruebas

Propuesta pendiente de aprobación para Zentryx PRO Pruebas, proyecto `vgjojudvojnhmnmmlhnz`, empresa `allcalor-pruebas`. El cambio instala una lectura privada. La activación del transporte de apertura requiere su propia revisión.

## 1. Verificar el proyecto y las dependencias

1. Confirmar el identificador de proyecto en el panel autorizado de Supabase y contrastarlo con el host TLS de la conexión directa `db.vgjojudvojnhmnmmlhnz.supabase.co`. Usar `sslmode=verify-full` con la CA aprobada. El ajuste `zx_fichaje.proyecto_pruebas` registra el destino declarado por el operador. La comprobación en la base exige además que `config_empresa` contenga exclusivamente la empresa de Pruebas y que exista la tabla privada de retos instalada en ese proyecto.
2. Una vez autorizado el acceso, ejecutar el [inventario de solo lectura](../sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql). Conservar la salida como evidencia de revisión. Comprueba los propietarios, roles y membresías, las ACL por tabla y columna, los privilegios efectivos y las dependencias de identidad, calendario e historial. La salida contiene metadatos y un indicador de empresa.
3. Verificar que `zx_identidad_privada.contexto_empresa(uuid)` resuelva la sesión autenticada a una sola cuenta de Pruebas y que `zx_rls_privado.estado_avisos_pruebas_v1()` sea el diagnóstico aprobado. Contrastar las huellas, los propietarios y los ajustes de seguridad con el catálogo autorizado. Confirmar que el operador tiene `CREATEROLE`, capacidad para crear el esquema privado y autoridad para conceder los permisos de lectura descritos en el SQL. La ausencia de `zx_fichaje_apertura_prueba` es compatible con esta instalación.

## 2. Contrastar las tablas canónicas

Comparar el inventario de `public.control_fichajes_config` y `public.solicitudes_laborales` con el DDL canónico aprobado. Cada tabla debe tener `PRIMARY KEY (id)`, RLS activa y las columnas y tipos que consume la pasarela. Mantener los tipos y valores por defecto de `id`, las restricciones, los índices, los propietarios y las políticas existentes. El ensayo usa dos tipos de `id` ficticios para comprobar que la pasarela no depende de un generador concreto.

La revisión de catálogo disponible acredita los campos de lectura, pero carece del DDL completo de claves, valores por defecto y restricciones, y registró que faltaban ambas tablas en Pruebas. Si el inventario confirma alguna ausencia, detener la instalación y llevar a revisión un artefacto de DDL **solo de esquema** con las definiciones canónicas completas y las políticas aprobadas para Pruebas. La propuesta adjunta consume las tablas ya verificadas y rechaza el nombre legado y las políticas `SELECT` aplicables a `PUBLIC` en esas fuentes.

## 3. Instalar y comprobar

Tras aprobar el inventario y resolver las dependencias, ejecutar la [propuesta transaccional](../sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql) en esa misma conexión verificada, con parada ante el primer error. Ejemplo de comandos para un operador autorizado con credenciales gestionadas y la CA configurada:

```sh
zentryx_pruebas='host=db.vgjojudvojnhmnmmlhnz.supabase.co port=5432 dbname=postgres user=postgres sslmode=verify-full'
zentryx_marca="SET zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz'"
psql -X -v ON_ERROR_STOP=1 --dbname="$zentryx_pruebas" \
  -c "$zentryx_marca" -f sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql
# Ejecutar la siguiente línea únicamente tras la aprobación expresa del inventario y del DDL.
psql -X -v ON_ERROR_STOP=1 --dbname="$zentryx_pruebas" \
  -c "$zentryx_marca" -f sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql
```

Repetir el inventario y comprobar estos resultados:

- `zx_fichaje_cobertura_propietario` es el dueño de la función privada. Tiene `NOLOGIN`, `NOSUPERUSER`, `NOBYPASSRLS`, lectura solo sobre las columnas necesarias y RLS de cuenta propia. Los propietarios de las tablas conservan sus objetos y permisos.
- `zx_fichaje_cobertura_lector` tiene `NOLOGIN` y ejecución de la pasarela. La lectura directa de las tablas y la ejecución por roles web deben aparecer denegadas. Ambos roles carecen de membresías de ejecución o herencia. PostgreSQL puede dejar al creador de los roles con `ADMIN` de administración, sin `SET` ni `INHERIT`.
- Probar la pasarela con dos identidades sintéticas y una sesión inválida mediante un ensayo autorizado. Contrastar una lectura de cuenta propia, el rechazo de la cuenta ajena y el bloqueo cuando falte una política de cobertura. Mientras la pasarela siga aislada, el transporte de apertura carece de autorización para usar el rol lector.

Si falla la validación transaccional, confirmar que se revirtió la instalación. Para retirar una instalación aprobada, retirar primero sus dos políticas `zx_cobertura_cuenta_propia`, después las funciones y el esquema privado con `RESTRICT`, y finalmente revocar los permisos específicos y eliminar los dos roles tras revisar dependencias. Conservar las tablas canónicas y sus datos.

## Acreditación de ausencias antes de activar

`solicitudes_laborales` registra permisos y ausencias por intervalo. Su presencia o una consulta vacía carecen de valor como prueba de cobertura completa del piloto. `condiciones_importacion` conserva evidencia histórica por fecha y no acredita el día de una apertura nueva. En esta revisión no consta una fuente vigente que certifique esa cobertura.

El mecanismo propuesto es una acreditación firmada y de alcance diario, mantenida por la persona responsable del registro de ausencias que Allcalor designe y revisada por dirección técnica. Debe identificar empresa, usuario, fecha civil en `Europe/Madrid`, fuente contrastada, emisor, vigencia y referencia de revisión. Una ausencia nueva, una revocación o el fin de vigencia invalida la acreditación. El proveedor privado de `acreditarAusencias` verificará la firma y la coincidencia del alcance antes de devolver cobertura completa. La propuesta deja ese proveedor sin activar. La apertura conserva `ZX_CONDICIONES_NO_VERIFICADAS` hasta disponer de esa evidencia y de lectura completa del historial en la transacción autorizada.
