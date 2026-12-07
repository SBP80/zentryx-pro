# Primera prueba funcional de ZX Fichaje en iPhone

Destino exclusivo **Zentryx PRO Pruebas** `vgjojudvojnhmnmmlhnz`, empresa `allcalor-pruebas`. Apertura y cierre ya tienen sus permisos inactivos instalados. [Apertura](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7473586114) · [Cierre](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7495777349)

## Preparación

- El catálogo del 7 de diciembre de 2026 identifica una única cuenta activa vinculada y confirmada que cumple el rol y los módulos `inicio`, `fichaje` y `horas_extra`. Tiene un horario activo compatible con los cinco bloques heredados. Hay una sesión en el catálogo, cuya validez desde Safari se confirma al iniciar la prueba. Falta su control en `control_fichajes_config`. Usar esa cuenta y completar únicamente su fila canónica cuando se aprueben sus valores.
- Los roles de apertura, pausas y cierre tienen acceso a sus pasarelas previstas. Permanecen sin login ni delegación efectiva. La validación en servidor requiere conexiones separadas y autenticadas con TLS verificado. En pausas el candidato exige el rol dedicado como `session_user` y `current_user`. La composición candidata todavía carece de rutas HTTP publicadas para estos tres movimientos.
- El calendario registrado marca festivos el 7 y el 8 de diciembre. El primer día ordinario candidato es el miércoles 9 de diciembre, sujeto a que la sesión, el día, la plantilla y la cobertura sean válidos en el momento del ensayo. La prueba se agenda después de contar con autorización y configuración.
- Allcalor debe designar a quien revisa la fuente de ausencias, aprobar esa fuente y facilitar el identificador de emisor y la clave **pública** Ed25519. La acreditación se emite para la única cuenta y la fecha civil de Madrid. La clave privada permanece con el emisor. El emisor de retos de dispositivo cumple otra función.

## Registro persistente propuesto

El inventario de Pruebas carece de buckets y de un registro específico de acreditaciones. La propuesta usa la infraestructura existente de Supabase Storage con el bucket privado `zx-fichaje-acreditaciones-pruebas`. Su creación y las políticas de acceso requieren autorización. Las tablas canónicas conservan la configuración y las solicitudes laborales.

El [lector de servidor](../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs) descarga dos objetos privados en cada intento. Usa una identidad técnica de lectura sin vínculo con la cuenta laboral y limita los nombres a la cuenta y fecha. `acreditaciones/<usuario_id>/<fecha>.json` contiene la acreditación firmada. `revocaciones/<usuario_id>/<fecha>.json` contiene `{"version":1,"revocadas":[]}` o la lista acumulada de UUID retirados. La lista debe existir y ser legible incluso si está vacía.

La política de lectura debe limitarse al UUID Auth del lector, al bucket y a los prefijos de la cuenta aprobada. El operador de publicación necesita su propia identidad autorizada y permisos en esos mismos prefijos. La prueba previa debe demostrar que un usuario web, una cuenta distinta y el lector al intentar escribir reciben un rechazo. La sesión técnica se gestiona solo en servidor. La apertura conserva el bloqueo ante ausencia aprobada, firma inválida, caducidad o revocación.

El publicador autorizado mantiene un único escritor por cuenta y fecha. En una corrección agrega primero el UUID retirado al índice, conserva íntegra la lista y emite una acreditación con UUID distinto después de volver a comprobar la fuente. Las lecturas de servidor usan el índice actual sin caché. Los objetos son privados y la evidencia se conserva durante el ensayo.

## Guion de aceptación

1. **Antes de habilitar.** Desde una URL de Pruebas aprobada, abrir Safari en el iPhone y verificar el proyecto y la cuenta con una sesión auténtica. Comprobar la configuración individual, el calendario del día, la acreditación y el historial de la cuenta. Debe estar libre de otra jornada abierta. Validar las tres conexiones de servidor y la privacidad del registro. La UI y la API deben mostrar que el transporte sigue desactivado.
2. **Al autorizar la primera ejecución.** Usar la cuenta y fecha aprobadas. Crear seis marcas en orden mediante el registro vinculado, incluidas las dos de descanso y las dos de comida. Capturar al menos una en modo avión, cerrar y reabrir el perfil y verificar que se conserva su UUID y su hora. Mantener la copia local y el icono existente.
3. **Al recuperar conexión.** Sincronizar en el orden de la cola y exigir un cotejo del historial después de cada envío. Repetir el cotejo ante una respuesta perdida. Un UUID ya confirmado debe conservarse sin enviarse de nuevo. Ante conflicto, sesión distinta o historial incompleto, detener el envío y conservar la cola.
4. **Criterio final.** Confirmar una jornada cerrada, seis fichajes con los UUID originales y los totales esperados. Si la jornada genera minutos extra, confirmar una única liquidación coherente. Si no corresponde, confirmar cero. Verificar de nuevo que la copia local sigue presente y registrar el resultado sin nombres, tokens ni documentos de ausencias.

El laboratorio cubre las seis marcas y las respuestas perdidas con PostgreSQL 17 y Storage simulado. WebKit móvil comprueba IndexedDB en un perfil persistente. El iPhone físico y las conexiones auténticas se verifican en el ensayo autorizado.
