# Primera prueba funcional de ZX Fichaje en iPhone

Destino exclusivo **Zentryx PRO Pruebas** `vgjojudvojnhmnmmlhnz`, empresa `allcalor-pruebas`. Apertura y cierre ya tienen sus permisos inactivos instalados. [Apertura](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7473586114) · [Cierre](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7495777349)

## Preparación

- La cuenta ficticia del piloto está confirmada, vinculada y marcada en Auth. Tiene horario de 08:00 a 17:00 y control individual activo. El RPC de historial exige sesión auténtica y el rol piloto de desarrollador con los módulos `inicio`, `fichaje` y `horas_extra`. La prueba con trabajadores ordinarios queda pendiente de una revisión de acceso específica. [Operación 1 verificada](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7497203850)
- Los roles de apertura, pausas y cierre tienen acceso a sus pasarelas previstas. Permanecen sin login ni delegación efectiva. La validación en servidor requiere conexiones separadas y autenticadas con TLS verificado. En pausas el candidato exige el rol dedicado como `session_user` y `current_user`. La composición candidata todavía carece de rutas HTTP publicadas para estos tres movimientos.
- La configuración de Storage se acotó al 9 de diciembre de 2026. Si el ensayo se agenda para otro día, hace falta aprobar el nuevo inventario y revisar ambas rutas de Storage para esa fecha civil de Madrid.
- Allcalor designó a Sergio Barro Parejo como responsable autorizador y aprobó un inventario ficticio vacío para el 9 de diciembre. El 9 de diciembre aplazó la operación 3 y la creación de la clave Ed25519. La custodia y la firma se probaron con claves de laboratorio. El secreto real, el registro de su huella y la publicación quedan pendientes. El emisor del permiso local del dispositivo usa ES256 y cumple otra función. [Ensayo de firma](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7498027756) · [Atajo ensayado](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7499871376)

## Registro persistente en Pruebas

El bucket privado `zx-fichaje-acreditaciones-pruebas` está creado y vacío. La migración `20261207220317` instaló tres políticas acotadas a las identidades técnicas y a las dos rutas del piloto. Las tablas canónicas conservan la configuración y las solicitudes laborales. [Operación 2 verificada](https://github.com/SBP80/zentryx-pro/pull/6#issuecomment-7497563412)

El [lector de servidor](../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs) descarga dos objetos privados en cada intento. Usa una identidad técnica de lectura sin vínculo con la cuenta laboral y limita los nombres a la cuenta y fecha. `acreditaciones/<usuario_id>/<fecha>.json` contiene la acreditación firmada. `revocaciones/<usuario_id>/<fecha>.json` contiene `{"version":1,"revocadas":[]}` o la lista acumulada de UUID retirados. La lista debe existir y ser legible incluso si está vacía.

El lector y el publicador tienen identidades independientes. El ensayo de instalación y la verificación posterior de sus políticas pasaron 120 comprobaciones cada uno. La sesión técnica se gestiona solo en servidor. La apertura conserva el bloqueo ante ausencia aprobada, firma inválida, caducidad o revocación.

El publicador autorizado mantiene un único escritor por cuenta y fecha. En una corrección agrega primero el UUID retirado al índice, conserva íntegra la lista y emite una acreditación con UUID distinto después de volver a comprobar la fuente. Las lecturas de servidor usan el índice actual sin caché. Los objetos son privados y la evidencia se conserva durante el ensayo.

## Acceso online independiente

V1007 permite iniciar sesión, validar el historial de la cuenta, capturar marcas locales con conexión y cotejarlas cuando el emisor del permiso offline está sin configurar. Para la prueba hace falta inyectar la clave publicable de Supabase Pruebas y usar una cuenta elegible. En ese modo se ocultan el vínculo y el acceso offline, se bloquean nuevas marcas si se pierde Internet y el envío histórico permanece desactivado. La prueba de WebKit usa una cuenta ficticia y solo admite las llamadas de Auth y del RPC de historial. Falta comprobar este acceso con una sesión real de Safari en el iPhone.

## Guion de aceptación

1. **Antes de habilitar.** Desde una URL de Pruebas aprobada, abrir Safari en el iPhone y verificar el proyecto y la cuenta con una sesión auténtica. Comprobar la configuración individual, el calendario del día, la acreditación y el historial de la cuenta. Debe estar libre de otra jornada abierta. Validar las tres conexiones de servidor y la privacidad del registro. La UI y la API deben mostrar que el transporte sigue desactivado.
2. **Al autorizar la primera ejecución.** Usar la cuenta y fecha aprobadas. Crear seis marcas en orden mediante el registro vinculado, incluidas las dos de descanso y las dos de comida. Capturar al menos una en modo avión, cerrar y reabrir el perfil y verificar que se conserva su UUID y su hora. Mantener la copia local y el icono existente.
3. **Al recuperar conexión.** Sincronizar en el orden de la cola y exigir un cotejo del historial después de cada envío. Repetir el cotejo ante una respuesta perdida. Un UUID ya confirmado debe conservarse sin enviarse de nuevo. Ante conflicto, sesión distinta o historial incompleto, detener el envío y conservar la cola.
4. **Criterio final.** Confirmar una jornada cerrada, seis fichajes con los UUID originales y los totales esperados. Si la jornada genera minutos extra, confirmar una única liquidación coherente. Si no corresponde, confirmar cero. Verificar de nuevo que la copia local sigue presente y registrar el resultado sin nombres, tokens ni documentos de ausencias.

El laboratorio cubre las seis marcas y las respuestas perdidas con PostgreSQL 17 y Storage simulado. WebKit móvil comprueba IndexedDB en un perfil persistente. El iPhone físico y las conexiones auténticas se verifican en el ensayo autorizado.
