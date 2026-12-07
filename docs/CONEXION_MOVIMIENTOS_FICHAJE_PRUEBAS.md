# Conexión candidata de movimientos de ZX Fichaje

El [cierre del punto 4](https://github.com/SBP80/zentryx-pro/issues/5#issuecomment-7468837524) registra la migración `20261207012312` del proyecto Supabase Pruebas `vgjojudvojnhmnmmlhnz`. La cobertura laboral, las tablas canónicas y su lector ya están instalados allí. Este paso ensaya la conexión en PostgreSQL desechable y conserva la instalación registrada.

## Composición para el piloto

`crearConexionMovimientosPruebas` enlaza el planificador y escritor de apertura, la pasarela candidata de pausas y el escritor de cierre. Usa el verificador de Supabase Auth de Pruebas y exige tres proveedores de conexión separados. La opción de escritura se inicializa desactivada. El coordinador envía una operación por ejecución, con los identificadores del registro vinculado, y decide a partir de un nuevo cotejo. El flujo de recuperación histórica conserva su entrada propia.

La lectura de apertura utiliza el horario y el calendario de servidor y la acreditación firmada de ausencias. El rol acotado comprueba los datos con el RPC `zx_historial_movimientos_pruebas_v1` en la misma transacción serializable. Una discrepancia entre las jornadas visibles y el historial de la cuenta impide la apertura. La cobertura de `config_empresa`, `horarios_usuario` y `festivos` conserva sus comprobaciones. Los datos del cliente no sustituyen ese contexto.

## Dependencias para una futura autorización

- **Identidad, cobertura y calendario.** Verificar sesión vigente de Pruebas, cuenta y permisos `inicio`, `fichaje` y `horas_extra` allí donde los requieren las funciones. Probar con el rol de apertura autorizado la ejecución del lector de cobertura y del RPC de historial, las lecturas laborales completas y las comprobaciones de UUID reutilizados. La autorización de apertura y la de cierre están instaladas en Pruebas. El [guion del piloto en iPhone](PILOTO_IPHONE_ZX_FICHAJE_PRUEBAS.md) recoge los requisitos previos a una conexión funcional.
- **Escritura.** Confirmar por separado las conexiones con los roles de apertura, pausas y cierre, sus permisos mínimos y la pertenencia al proyecto de Pruebas. Verificar el alcance de cada rol y la pasarela de pausas antes de configurar cualquier transporte. La composición candidata todavía carece de rutas HTTP publicadas y el flujo instalado del iPhone conserva sus entradas actuales.
- **Ausencias.** Allcalor debe designar al emisor autorizado, aprobar la lista de cuentas del piloto y establecer la fuente que acredita la cobertura por cuenta y fecha de Madrid. La comprobación exige un documento vigente y firmado. La falta de acreditación, su revocación y una ausencia aprobada en SQL bloquean la entrada.
- **Persistencia.** Las capturas y sus UUID viven en el IndexedDB del registro vinculado. El cotejo conserva el registro local. El lector de acreditaciones necesita una fuente privada, persistente y compartida entre las instancias del servidor, con lectura actualizada y revocaciones conservadas. El disco efímero de un despliegue de Vercel carece de esas garantías. El ensayo de integración simula el registro privado de Supabase Storage. Las pruebas del adaptador de fichero usan un directorio temporal.

## Ensayo funcional

El ensayo conecta el registro vinculado, el adaptador de historial y el coordinador con los tres transportes de laboratorio en PostgreSQL 17. Usa cuentas, sesiones, claves y movimientos ficticios. Comprueba las seis marcas de una jornada, el bloqueo sin cobertura o con ausencias, el cotejo ante resultados incompletos por RLS y la reapertura del coordinador tras perder respuestas de pausa y salida. La lectura posterior confirma los mismos UUID y conserva la copia local, con una jornada, seis fichajes y una sola liquidación de horas extra. GitHub Actions ejecuta este ensayo como `Conexión de movimientos con PostgreSQL 17`.
