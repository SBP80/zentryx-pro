# Instalación de la cobertura de apertura en Supabase Pruebas

Propuesta para Zentryx PRO Pruebas, proyecto `vgjojudvojnhmnmmlhnz`, empresa `allcalor-pruebas`. La referencia del esquema es el [inventario de dirección técnica del 7 de diciembre de 2026](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7468516779). El inventario confirma que faltan las dos tablas canónicas y los roles de cobertura, y que existen las dependencias de identidad, calendario e historial. El preflight completo y la aprobación de la vía de instalación siguen pendientes. La conexión PostgreSQL directa requiere su propia verificación TLS.

## Vía del conector de gestión de Supabase Pruebas

1. Identificar y fijar el proyecto **Zentryx PRO Pruebas** con la referencia `vgjojudvojnhmnmmlhnz` en el conector. Confirmar esa referencia en las herramientas que reciban `project_id` y en la configuración de las que lo tengan fijado. Esta comprobación identifica el destino de gestión. La verificación TLS de una conexión PostgreSQL directa es independiente.
2. Para el preflight, usar `execute_sql` en modo de solo lectura y en ese proyecto. Ejecutar por separado cada consulta `SELECT` o `WITH … SELECT` del [inventario](../sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql) para conservar todos los resultados. El indicador `declaracion_pruebas` corresponde al ajuste de sesión del procedimiento directo. En el conector, contrastar el ID fijado y los marcadores `empresa_exclusiva_pruebas` y `retos_pruebas`, ambos verdaderos. Revisar también el rol, dependencias, tablas y permisos antes de aprobar la instalación. Un `SELECT` en una vista interna solo cuenta como acceso efectivo si el rol dispone también de `USAGE` en su esquema.
3. Solicitar aprobación expresa de la instalación por esta vía, con el ID del proyecto y el commit revisado. Una vez aprobada, usar `apply_migration` para el [SQL de instalación](../sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql), con nombre `zx_fichaje_cobertura_apertura_pruebas_v1` y el mismo `project_id`. Enviar el SQL íntegro en una sola petición, con `SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';` inmediatamente después de `BEGIN;`. Así el marcador y el instalador quedan en la misma transacción. Si el conector devuelve un error, revisar la migración y el catálogo de Pruebas antes de reintentar.
4. Repetir el preflight en solo lectura y aplicar los criterios de comprobación de la sección de instalación. La instalación aislada puede revisarse antes de designar al emisor. La activación del transporte requiere validar ese emisor, las cuentas piloto y el rol autorizado.

## Comprobaciones previas para conexión PostgreSQL directa

1. Confirmar el proyecto en el panel autorizado y contrastar el destino TLS `db.vgjojudvojnhmnmmlhnz.supabase.co` con `sslmode=verify-full` y la CA aprobada. El ajuste `zx_fichaje.proyecto_pruebas` registra el destino declarado por el operador. El servidor exige además la empresa exclusiva `allcalor-pruebas` y el marcador privado de retos de Pruebas.
2. Ejecutar el [preflight de solo lectura](../sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql) tras autorización, guardar su salida y contrastarla con el inventario. Revisar dependencias, propietarios, grants efectivos y que el operador pueda crear roles y delegar las lecturas indicadas. La instalación funciona con el rol de apertura ausente.
3. Confirmar que las dos tablas canónicas faltan. Si aparecen ambas, comparar su DDL y permisos con el inventario antes de reutilizarlas. Si solo existe una, el instalador se detiene para revisar el estado parcial. Revisar también cualquier objeto con el nombre legado.

## Instalación por conexión directa, comprobación y retirada

El [SQL de instalación](../sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql) crea las tablas vacías con los tipos, valores por defecto, claves e índice del inventario y habilita RLS en la misma transacción que el lector. Usa políticas propias del piloto. El propietario funcional tiene lectura por columna y cuenta, y el rol lector solo puede ejecutar la pasarela privada. Ambos roles son `NOLOGIN`. Los roles web carecen de acceso directo a las tablas nuevas. El lector conserva como requisito la sesión autorizada de Pruebas y el calendario aprobado por el diagnóstico existente.

Ejemplo para un operador autorizado con credenciales gestionadas y la CA configurada:

```sh
zentryx_pruebas='host=db.vgjojudvojnhmnmmlhnz.supabase.co port=5432 dbname=postgres user=postgres sslmode=verify-full'
zentryx_marca="SET zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz'"
psql -X -v ON_ERROR_STOP=1 --dbname="$zentryx_pruebas" \
  -c "$zentryx_marca" -f sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql
# Tras la aprobación de instalación, ejecutar el SQL en la conexión verificada.
psql -X -v ON_ERROR_STOP=1 --dbname="$zentryx_pruebas" \
  -c "$zentryx_marca" -f sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql
psql -X -v ON_ERROR_STOP=1 --dbname="$zentryx_pruebas" \
  -c "$zentryx_marca" -f sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql
```

Verificar que cada tabla tiene `id uuid` como clave primaria, la unicidad de `control_fichajes_config.usuario_id` y el índice `idx_control_fichajes_config_usuario`. El preflight posterior debe mostrar RLS activa y al propietario explícito de la función. Contrastar la ejecución por el lector y la denegación de acceso directo y desde roles web. Probar con dos cuentas ficticias, una sesión inválida y una acreditación revocada antes de considerar la activación del transporte.

Un fallo de instalación revierte las tablas nuevas, las políticas, las funciones y los roles de esa transacción. Para retirar una instalación completada y todavía aislada, revisar las dependencias y ejecutar el [SQL de retirada](../sql/pendientes/SQL_RETIRAR_COBERTURA_APERTURA_PRUEBAS_V1.sql) con la misma conexión y el mismo operador. La retirada elimina la pasarela, sus políticas y roles dedicados. Conserva las tablas canónicas, su RLS, claves, índices, propietarios, políticas ajenas al paquete y datos.

## Acreditación de ausencias del piloto

La persona responsable del registro de ausencias que designe Allcalor revisa la fuente autorizada para la cuenta y la fecha y firma con Ed25519. La acreditación incluye un UUID propio, la empresa de Pruebas, el UUID del usuario, la fecha civil de Madrid, el emisor, una referencia opaca a la revisión y las horas UTC de emisión y vencimiento. La vigencia máxima es de 24 horas y termina como máximo al cerrar ese día civil. La clave privada permanece bajo control del emisor. El servidor recibe las claves públicas aprobadas y la lista explícita de cuentas piloto.

El [módulo de servidor](../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs) requiere un registro privado con almacenamiento persistente y compartido por todas las instancias del piloto. El almacenamiento local efímero de Vercel carece de esas garantías. Solo el operador responsable publica o revoca. El proceso de lectura necesita acceso para leer el registro. Publicar sustituye el documento de la cuenta y fecha en una operación atómica. Revocar crea una marca persistente por UUID, de modo que restaurar el archivo firmado anterior no reactiva la acreditación. Para emitir de nuevo se requiere comprobar la fuente y usar un UUID distinto. La falta de acceso al registro, una firma inválida, la expiración y una cuenta ajena bloquean el lector. Una ausencia aprobada en SQL también bloquea aunque exista una firma vigente.

Estas son las operaciones del módulo, para su uso desde el proceso privado del piloto y desde el puesto autorizado de firma:

```js
import {
  crearAcreditadorAusencias,
  crearRegistroAcreditacionesAusencias,
  firmarAcreditacionAusencias
} from "./server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs";
import {crearLectorCoberturaCanonica} from "./server/fichaje/cobertura_apertura_canonica_v1001.mjs";

const registro = crearRegistroAcreditacionesAusencias(rutaPrivadaAbsoluta);
// Emisor autorizado. datosRevisados contiene version, id, empresa_id, usuario_id, fecha,
// emisor, referencia, emitida_en y vence_en. La clave privada se carga solo en este puesto.
await registro.publicar(firmarAcreditacionAusencias(datosRevisados, clavePrivadaEd25519));
// Revocación o corrección en el registro autorizado.
await registro.revocar(idDeLaAcreditacionRetirada);

// Servidor. Esta ruta recibe solo la lista del piloto y las claves públicas de los emisores.
const acreditarAusencias = crearAcreditadorAusencias({
  emisores: clavesPublicasPorEmisor,
  usuariosPiloto,
  leerVigente: registro.leerVigente
});
const leerCoberturaLaboral = crearLectorCoberturaCanonica({acreditarAusencias});
```

Inyectar `leerCoberturaLaboral` en `crearLectorContextoApertura` únicamente cuando se aprueben el emisor, las cuentas piloto, el registro privado compartido y el alcance de lectura con el rol real. Cada intento consulta la vigencia actual. Una revocación bloquea las lecturas siguientes y exige revisar las operaciones que ya estuvieran en curso. El proceso permanece aislado hasta esa validación y la autorización del transporte.
