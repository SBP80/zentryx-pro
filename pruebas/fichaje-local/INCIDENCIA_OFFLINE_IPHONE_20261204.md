# ZX Fichaje — incidencia de apertura en Safari (04/12/2026)

- V1001: diez pruebas manuales superadas; seis movimientos locales conservados.
- V1003: CI 47431308018 correcta, 16 recursos, reapertura con servidor HTTP 503; no equivale a modo avión real.
- iPhone, V1003: mensaje de interfaz preparada a las 22:49; al recargar Safari en modo avión a las 22:50 aparece error de red nativo. Hay también un aviso de acceso rechazado que se estudiará por separado. La causa exacta de la recarga no está confirmada.
- V1004 candidata: el Service Worker reconoce las dos rutas de entrada por pathname, independientemente de los parámetros. Se comprueba con conexión HTTP interrumpida y navegación nueva con query. No se amplía el ámbito del worker ni se interceptan endpoints de servidor, no se cambian credenciales, reglas laborales, IndexedDB o envío remoto. El resultado en iPhone sigue pendiente. V1001 y V1003 quedan sin modificar en sus despliegues.
