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

## Programador temporal de simulación — 28/11/2026

- Edge `zx-avisos-simulacion` V1 instalada, archivos idénticos al commit `dae34ec6f5cb5243c3631649ddf345143f270b41`. Pruebas GitHub 46124509248: 282/282 correctas.
- Configuración privada Vault `zx_avisos_cron_simulacion_v1`: una fila, destino habitual validado por la orden V4 aceptada, sin exponer huella ni token.
- `pg_cron` 1.6.4 y `http` 1.6 instalados. `pg_net` fue instalado, sus permisos de cola no se pudieron restringir con el rol postgres y se retiró sin CASCADE, tras comprobar cola vacía y ausencia de trabajos o disparadores dependientes. No se usó para transmitir secretos.
- Llamada HTTP directa real: 200, simulación correcta, horario completo, cero avisos. Primer ciclo cron real confirmado correctamente el 28/11/2026 a las 09:14 hora Madrid.
- Tarea `zx-avisos-simulacion-v1`, jobid 1, cada minuto, prueba de diez minutos con desactivación automática prevista. No crear otra tarea del mismo nombre. La parada automática queda pendiente de comprobar cuando termine el plazo.
- SQL instalado: `sql/pendientes/SQL_AVISOS_CRON_SIMULACION_V1.sql`. No repetir. Migraciones registradas:
- `20261128081214 / zx_avisos_extensiones_cron_v1`
- `20261128081231 / zx_avisos_proteger_cola_cron_v1`
- `20261128081310 / zx_avisos_http_directo_v1`
- `20261128081354 / zx_avisos_cron_simulacion_v1`
- `20261128081427 / zx_avisos_retirar_pg_net_no_usado_v1`
- Producción V3677 y servicio de registro V10 intactos; cero reservas, cero empresas habilitadas. El programador solo llama al simulador; todavía no hay envío automático.

## Función de envío piloto — 28/11/2026

- Edge `zx-avisos-cron` V1 instalada, los diez archivos coinciden con el commit `73352f62a5222857976c9e7a8d2cb459fafd7f5d`. GitHub Actions 46125121934: 289/289 correctas.
- Vault `zx_avisos_cron_envio_v1`: una configuración privada independiente de la de simulación, mismo destino habitual confirmado, `modo=desactivado`. No mostrar token ni huella.
- Comprobación HTTP real: credencial correcta HTTP 200, estado desactivado, preparado=true; sin token 401; token incorrecto 401; origen navegador 405.
- Requiere autorización piloto con caducidad máxima de siete días, preferencias de empresa expresas solo Fichaje, ninguna otra empresa habilitada y simulador detenido. Revalida autorización antes de cada envío.
- A las 09:18 Madrid: 5 ejecuciones cron de simulación correctas, 0 fallidas, parada automática aún pendiente de verificar. No hay cron de envío real, no hay preferencias de empresa configuradas, cero reservas y cero empresas habilitadas. Producción V3677 intacta.
- Pendiente validar fin de simulación y configurar preferencias piloto antes de autorizar envíos reales. No ejecutar SQL ya aplicado ni activar informes semanales.

## Preferencias piloto guardadas — 28/11/2026

- Una fila de `zx_avisos_privado.preferencias` creada para la empresa del destino habitual, revisión 1. No repetir la inserción.
- `habilitado=false`, `avisar_comida=true`, `avisar_normales=false`, `avisar_extras=false`, `margen_min=5`. Comida general copiada del horario personal ya confirmado (14:00–15:00) por exigencia de campos no nulos; el motor prioriza las horas personales. Horas de informes conservan los valores por defecto inactivos.
- Horario personal verificado: 08:00–17:00, comida 14:00–15:00, 480 min de lunes a viernes, 0 sábado y domingo. No modificado.
- Envío Vault sigue en modo desactivado; no existe tarea cron de envío. Diez ejecuciones de simulación correctas, ninguna fallida, a las 09:23 Madrid. Cero reservas. Pendiente comprobar la parada automática del simulador antes de activar piloto.
- Producción V3677, Fichaje V3168, sin cambios.

## Cierre de la simulación y revisión del receptor — 28/11/2026

- Simulador: 11 ejecuciones correctas (10 llamadas de simulación y un ciclo final de parada), 0 fallos; tarea jobid 1 inactiva a las 09:24 Madrid.
- Activación del piloto no realizada: operación bloqueada por controles de seguridad de la herramienta. Consulta posterior confirmó cero tareas activas, cero empresas habilitadas y cero reservas. No intentar eludir el bloqueo.
- Producción app/index V3677, Fichaje V3168, receptor `sw-avisos.js` V1. Receptor idéntico en main y Desarrollo. Se revisan cuatro textos de fichaje, tags independientes y acceso normal al tocar la notificación.
- Limitación: si la aplicación está abierta en otro módulo, el receptor V1 enfoca la ventana existente sin garantizar la navegación a Fichaje. Pendiente tratar en un cambio separado y probar en iPhone. No se ha modificado el receptor ni la aplicación de Producción.


## Archivo semanal de Pruebas — 03/12/2026

- Exclusivamente base de Pruebas. Producción mantiene app/index V3677 y no tiene la tabla de archivo semanal.
- Migraciones aplicadas: zx_pruebas_archivo_informes_v1_servidor_privado; zx_pruebas_archivo_reserva_unica_periodo; zx_pruebas_archivo_lectura_propia_sesion_v1.
- 28 comprobaciones SQL superadas. Lectura autenticada limitada a documentos enviados del propietario, trabajador, empresa y sesión vigentes, con módulo autorizado. Sin escrituras de navegador. Se conserva el PDF exacto y no se permiten dos reservas de envío del mismo trabajador, tipo y periodo.
- Transporte de lectura V1001 en src/core/informes_archivo_transporte.js (14 comprobaciones automatizadas). Pantalla aislada V1001 en pruebas/archivo-semanal, publicada desde el commit 800781a34af8ba31cb0698621a51d0da9fb14ff0. Acceso y apertura del PDF de horas normales validados manualmente en Safari iPhone el 03/12/2026.
- Dos registros de demostración exclusivamente en Pruebas, identificados por comprobantes ZX-PRUEBA-ARCHIVO-normales y ZX-PRUEBA-ARCHIVO-extras. Son simulaciones; no son comprobantes de proveedores. No migrar a Producción.
- El archivo semanal no está instalado en Producción. No modificar la autorización del piloto de avisos ni activar los envíos reales. Falta validar documentos contra datos laborales y configurar proveedores y destinatarios autorizados. No aceptar el PDF de horas normales con firmas locales como documento definitivo.
- Prueba de servicio de envío con PostgreSQL desechable y proveedores ficticios añadida en tests/informes/envio_postgres.test.mjs y .github/workflows/test-envio-postgres.yml. Ejecución GitHub Actions 47186619756, job 144540249878: 56 pruebas correctas, 0 fallos. PostgreSQL local real; proveedores ficticios. Incluye confirmaciones simultáneas, preservación del PDF, aislamiento y bloqueo de reenvíos ante resultado incierto.


## Contexto de firma V2 — 03/12/2026

- SQL_CONTEXTO_FIRMA_V2.sql en sql/pruebas, commit bb7a84824273ec75f374313d0091520b990408f7.
- Migración zx_pruebas_contexto_firma_v2 aplicada únicamente en Pruebas, tras nueve comprobaciones SQL reversibles. No ejecutar de nuevo.
- RPC public.zx_firma_contexto_v2(date) de solo lectura, con función privada que verifica vínculo de trabajador, sesión vigente, empresa y módulo Fichaje. Devuelve los datos laborales del día sin coordenadas ni direcciones. Rechaza días futuros, fines de semana, jornadas incompletas e identidades no autorizadas.
- Comprobación posterior: 30/11/2026, 1 jornada, 2 fichajes, 37149 segundos trabajados, 28800 de objetivo, 8349 extra. Permisos anónimos denegados, 2 PDF de prueba y registros anteriores conservados.
- No se ha instalado la tabla de firmas ni se guardan firmas todavía. No considerar este contexto una firma definitiva ni un informe listo para envío. Producción sin cambios.


## Almacenamiento de firma V2 — 03/12/2026

- SQL_FIRMAS_JORNADA_V2.sql en sql/pruebas, commit 143d996a6cb3990e290d03965cd154b3b6a2601a.
- Migración zx_pruebas_firmas_jornada_v2 aplicada únicamente en Pruebas. 16 comprobaciones reversibles correctas: contexto exacto, reintento sin duplicado, acceso directo bloqueado, historial conservado, cambio de fichaje obliga a revisar, sesión obligatoria.
- Tabla firmas_jornada_diaria con RLS y sin acceso directo de roles del navegador. RPC de guardar y consultar estado con identidad y sesión verificadas. Almacena imagen manuscrita y contexto; no es firma electrónica cualificada. Valida formato y dimensiones PNG, no descodifica íntegramente sus píxeles.
- Verificación posterior: tabla vacía, una jornada y dos fichajes intactos, 37149 segundos trabajados, dos PDF ficticios conservados. Producción sin cambios.

- Validación manual en Safari iPhone: 03/12/2026, 20:57:56 (Madrid). Dibujo de una X y guardado correctos. Verificación directa de Supabase: exactamente una marca de prueba, trabajador y empresa correctos, tiempos de la jornada coincidentes, estado vigente mediante RPC autenticada. Pantalla de prueba V1001, commit 2ce07fb10149a63222a23b859201ed933904a0f5. No es una firma definitiva ni un documento enviado.


## Parte semanal V2 — 03/12/2026

- SQL_PARTE_SEMANAL_V2.sql en sql/pruebas, commit 69c65f32cccf00d4b2e294c8e77eaa0d91b2269e. Migración zx_pruebas_parte_semanal_v2 aplicada únicamente en Pruebas. 10 comprobaciones reversibles y consulta posterior correctas.
- Vista previa de lunes a viernes, solo identidad y empresa propias, con imagen de marca vigente, horas ordinarias y estado de cada día. No acepta semanas futuras ni accesos anónimos. No permite enviar ni declarar definitivo ningún documento. Jornadas múltiples, festivos y ausencias requieren revisión adicional; no se presume ausencia justificada por falta de registros.
- Semana 30/11–04/12: 1 marca vigente, 8 horas ordinarias, 3 días sin registros y 1 futuro en el momento de la prueba. Producción sin cambios. Falta conectar renderizado de PDF y calendario completo.


- PDF semanal V1002 validado manualmente en Safari iPhone el 03/12/2026 a las 21:06: marca recuperada del servidor, entrada/salida reales, 8 horas ordinarias y días pendientes visibles. Commit f7f3f9a6f50ab8b8be10a1fd781892b04b6bf52c. V1001 conservada. No es documento definitivo.

## Horas extra semanal V2 — 03/12/2026

- SQL_EXTRAS_SEMANAL_V2.sql en sql/pruebas, commit da9070915b4e8278deffd8144cb609711ef0729a. Migración zx_pruebas_extras_semanal_v2 aplicada en Pruebas. Nueve pruebas reversibles superadas.
- src/core/extras_semanal_pruebas.js V1001, commit f4e459eaabc0cd85ce9931874fbdab7fa7ddd7ab. Reutiliza cálculo de horas_extra.js con hora de Madrid y días sin registros pendientes. 12 pruebas automáticas superadas. Lectura autenticada posterior: periodo 27/11–03/12, 139 minutos, 34,75 EUR, tramo 16:00:27–18:19:37 del lunes, seis días sin registros por revisar. No genera ni envía documentos definitivos. Producción sin cambios.

- PDF de horas extra V1003 validado manualmente en Safari iPhone el 03/12/2026 a las 21:13: periodo 27/11–03/12, 2 h 19 min, 34,75 EUR, tramo 16:00:27–18:19:37, seis días sin registros y aviso de borrador visible. Commit 29d291caee25c2cff16313dc42f54949c39edda7. V1002 conservada; sin envíos reales.


## Recuperación del importador — 03/12/2026

- V1030 conserva la confirmación definitiva del piloto original; no se ha ampliado su alcance. El conector de Vercel sigue entregando incompleto el código de confirmación. No sustituirlo con una copia parcial ni saltar sus controles con escrituras administrativas.
- Nuevo candidato de revisión local en server/fichaje/revision_copia_recuperacion_v1001.mjs, commit f95642ca52cae7c93920f79e3fc1f5608ef538a1. Once comprobaciones de cálculo y rechazo con dependencias simuladas correctas. Las huellas diarias SHA256 de las copias originales del 1 y 2 de diciembre se recalcularon independientemente y coinciden con las condiciones verificadas. No se han publicado datos personales ni importado jornadas adicionales.
- Se mantiene el rol servidor de importación existente, sin conceder permisos nuevos. El horario actual de Pruebas sigue coincidiendo con las condiciones verificadas. El nuevo candidato es solo lectura y aún no está desplegado. Falta completar y validar el transporte de confirmación con el rol restringido.


## Plan de importación recuperado V2 — 03/12/2026

- SQL_PLAN_IMPORTACION_RECUPERACION_V2.sql en sql/pruebas, commit 54874c0329c0f5b341b673a984099bf6873df55f. Migración zx_pruebas_plan_importacion_recuperacion_v2 instalada únicamente en Pruebas. Función privada SECURITY INVOKER, accesible solo al rol servidor de importación existente; no concede acceso a anon ni authenticated.
- Seis comprobaciones reversibles utilizando las copias originales de 1 y 2 de diciembre, con el rol restringido: huellas diarias verificadas contra la última condición, importes de 60,00 y 39,75 EUR, copia alterada rechazada, multijornada rechazada, identidad ajena y sesión ausente bloqueadas. Tras corregir una referencia ambigua de columna, prueba correcta. Séptima comprobación posterior: copia original de 30/11 ya importada rechazada por coincidencia.
- Conservados 1 jornada, 2 fichajes, 1 extra y 1 marca de prueba. Producción sin cambios. No se han importado todavía las jornadas del 1 ni 2. Falta confirmación de escritura y transporte autenticado, sin ampliar el piloto anterior ni sustituir código incompleto.


## Confirmación de recuperación V2 — 03/12/2026

- SQL_CONFIRMAR_RECUPERACION_V2.sql en sql/pruebas, commit 934106aca54a425f9d6b3766a32980aeebf81da1. Migración zx_pruebas_confirmar_recuperacion_v2 instalada únicamente en Pruebas. Función privada SECURITY INVOKER, accesible al rol servidor restringido; requiere transacción serializable, identidad vigente, bloqueo por trabajador, huella y revisión confirmadas.
- Seis comprobaciones de escritura reversible superadas con las copias de los días 1 y 2, incluida detección de duplicado y rechazo de día actual/no verificado. Corregida la inserción de jornada_id_num, columna generada. Registros revertidos; los identificadores de secuencia pueden haber avanzado. No se ha habilitado un endpoint ni se han importado definitivamente los días pendientes.
- Recibidas cuatro copias acumulativas, coincidentes entre sí. El día 3 sigue pendiente de condiciones verificadas y cierre del día según el importador. No publicar archivos personales en GitHub. Próximo paso: transporte autenticado y pruebas de concurrencia con los demás escritores.


## Transporte de recuperación V1001 — 03/12/2026

- server/fichaje/transporte_recuperacion_v1001.mjs, commit f7823a7aa22846df90cf9b7419a0f3f60251f9df: 11 comprobaciones con dependencias simuladas correctas, verificación Auth, sesión, rol privado, módulo habilitado, transacción serializable, respuesta de guardado únicamente después del COMMIT y tratamiento de confirmación incierta. Consulta de autorización comprobada también con el rol real en Pruebas (una identidad autorizada, claims simulados dentro de transacción SQL).
- api/fichaje/recuperacion-v1001.mjs, commit 8abeee3f81361b2befb594ee5febdeea90db8813: 11 comprobaciones de configuración y HTTP correctas. Solo revisión; confirmación desactivada explícitamente. Reutiliza variables Preview existentes, exige certificado CA oficial y verificación TLS completa, no permite otro proyecto, host ni usuario de BD. No imprime credenciales.
- No desplegado: la variable ZX_FICHAJE_DB_CA no existe actualmente; no se ha podido recuperar el certificado completo desde el conector de Vercel ni descargarlo desde las fuentes consultadas. No desactivar la comprobación TLS. Recuperar CA oficial del panel Supabase y probar conexión real antes de habilitar la revisión. Sigue pendiente ensayo de concurrencia con otros escritores y confirmación de las copias.
- Sin cambios SQL ni de Producción en esta fase. V1030 y V1003 conservadas; no se han importado nuevas jornadas ni enviado documentos.


## Revisión de copias V1004 — 03/12/2026

- CA pública oficial descargada por GitHub Actions (ejecución 47208039637, job 144617589507). SHA256 del archivo 700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7. Certificado y nombre del pooler verificados mediante TLS 1.3, sin credenciales. Configurada ZX_FICHAJE_DB_CA exclusivamente en Preview. No se ha reducido la validación TLS.
- src/core/revision_copias_pruebas.js V1001, commit b71e6afc43892a068cf726bb9c26e288b099b263: 12 pruebas automáticas correctas (separación por día, orden, conservación de copia, duplicados, resultado de revisión y ausencia de escritura).
- pruebas/firma-jornada/index.html y firma-pruebas.js V1004, commit 934f8d047c302990aeeb0487afcecd6fc2678fc3: añade revisión acumulativa mediante el endpoint ya preparado, mantiene funciones de V1003. Preview dpl_D9xPhku6vjknimYhnPpkkFceGMFa READY, sin promoción a Producción. Pendiente comprobar autenticación y conexión real de la revisión desde una sesión de la aplicación. Confirmación desactivada, concurrencia con otros escritores pendiente. Conservados 1 jornada, 2 fichajes, 1 extra y 1 marca de prueba. No se han importado nuevos datos.


## V1005 — cookie de acceso a Preview — 03/12/2026

- V1004: prueba Safari 22:41 devuelve «Respuesta de revisión no válida». Ruta API comprobada directamente: GET devuelve 405 y JSON ZX_METODO_INVALIDO; build y lambda correctos. No se encontraron logs de la petición fallida. Se detectó credentials:omit en el fetch interno, incompatible con la cookie de autenticación de Vercel. Hipótesis principal pendiente de prueba real.
- V1005: cambio localizado a credentials:same-origin solo para /api/fichaje/recuperacion-v1001. Siete comprobaciones automáticas correctas; se conserva credentials:omit en las llamadas externas a Supabase, el token propio, el bloqueo de redirección y la revisión sin escritura. Versiones y query strings actualizadas. Commit 844fe5c5de1531e073fbcd2cdf74236258361863; preview dpl_9QnugYFLTVM2Axw3S71xqyNUtJ1L READY, target null. V1004 conservada. No se han modificado datos ni SQL. Pendiente repetir la revisión del JSON en Safari.

- V1005 validada manualmente en Safari iPhone el 03/12/2026 a las 22:47. La copia acumulativa de cuatro jornadas responde: 30/11 coincidencia bloqueada, 01/12 revisión correcta 12:00:57 y 60 EUR, 02/12 revisión correcta 10:39:06 y 39,75 EUR, 03/12 día actual no admitido. Se confirma la comunicación autenticada y la corrección de la cookie. Ninguna jornada guardada.

## Ensayo de concurrencia del importador V2

- Dos ensayos con el rol de importación real en Pruebas ejecutaron la confirmación de 01/12 dentro de transacciones revertidas. Se comprobó que la base conserva 1 jornada, 2 fichajes, 1 extra y 1 marca. Las consultas del conector fueron secuenciales, por lo que no demuestran concurrencia.
- Se añade fixture_concurrencia_v2.sql con datos ficticios (commit ba02e833e700082cf60be1e865b06fae4bf89fd6) y workflow test-importacion-concurrencia.yml (commit 3e9840ce23d8ae06f1d1665b6dbfa19068d346c0) que ejecuta las funciones SQL reales sobre PostgreSQL 17 aislado, dos conexiones simultáneas y reintento tras commit. No replica Auth/RLS completos ni otros escritores del piloto. Sin cambios en los datos ni despliegues.

- CI 47210967111, job 144627928553: completado correctamente. Segunda conexión bloqueada mientras la primera conserva el bloqueo, commit de la primera, reintento posterior rechazado y una sola jornada con dos fichajes y un registro de extra. Prueba con datos ficticios; no habilita todavía la escritura desde la aplicación ni acredita concurrencia con los escritores anteriores.


## Protección del piloto y confirmación desde V1006 — 03/12/2026

- SQL_PILOTO_UNICIDAD_V1.sql, commit bc7948f67b3ba52e348054ff3b2a9cb548495449; migración zx_pruebas_piloto_unicidad_v1 instalada solo en Pruebas. Tres índices únicos parciales para la empresa de Pruebas y las cuatro fechas 30/11–03/12: jornada por día, entrada/salida por jornada y extra por tipo/jornada. Se comprobaron los tres rechazos de duplicados con identificadores distintos, validez de índices y escritura reversible de 01 y 02/12 (total de tres jornadas, seis fichajes y 134,50 EUR en la transacción). Datos originales conservados. No extender índices a otros días ni a Producción; se requiere revisión antes de admitir jornadas múltiples. La protección evita duplicados, no constituye una prueba completa de todas las modificaciones posibles por los escritores anteriores.
- API de revisión mantiene escritura deshabilitada. Nueva ruta recuperacion-confirmar-v1001 solo en Preview, autenticada, limitada a 01 y 02/12 con huella/revisión del plan. Ocho comprobaciones de alcance correctas (commit e3e06d5a1da42372e16beb219dbd6c7a43b24903). revision_copias_pruebas.js V1002: nueve pruebas de plan y confirmación correctas (commit 73d1f16a8180026f6381c999b6e598c11f4ff7dd).
- index.html y firma-pruebas.js V1006: botón explícito de guardado de jornadas revisadas, sin reintento automático, detención ante resultado incierto. Ocho comprobaciones estructurales correctas. Commit 5b04f309f9e3b04985cf7d6f548b27e911ab520c; preview dpl_61C9jNhvxQsF7rWKFcXuX6qr2NFN READY, target null; GET de confirmación devuelve 405 JSON esperado, prueba autenticada de escritura pendiente. V1005 conservada. 03/12 no habilitado para confirmar. Ningún envío real ni modificación de Producción.

- V1006 validada manualmente en Safari iPhone el 03/12/2026 a las 23:02: revisión y guardado confirmado de 01 y 02/12. Cotejo posterior en Supabase Pruebas: tres jornadas cerradas, seis fichajes, tres registros extra pendientes por 134,50 EUR (538 minutos), una marca de prueba y cero jornadas duplicadas. RPC semanal autenticado y modelo extra comprobados con 24 horas ordinarias y 8 h 58 min extra; envíos bloqueados. 03/12 continúa pendiente de validación laboral y cierre del día. Sin cambios en Producción.


## Selector de jornadas V1007 — 03/12/2026

- index.html y firma-pruebas.js V1007: permite seleccionar 30/11, 01/12 y 02/12, consulta contexto y estado por fecha, limpia el dibujo al cambiar de día y bloquea el selector durante operaciones o confirmaciones inciertas. Mantiene los periodos de ambos PDF semanales y la importación V1006. Nueve comprobaciones estructurales y nueve pruebas de comportamiento con DOM y servidor simulados superadas.
- Commit e80930d0755323235b546dbcb6699a1c16c7e4e0. Preview dpl_41mqrftbCLaQUHDdTVujvXfEHPKG READY, target null y sin alias. Consulta autenticada de solo lectura en Supabase Pruebas confirma 30/11 vigente, 01/12 y 02/12 sin firma, tiempos 37149/43257/38346 segundos. No se han creado marcas nuevas. Falta prueba manual de selección y guardado de una marca de prueba en otra fecha. V1006 conservada, sin modificación SQL ni Producción. El día 3 sigue fuera del selector por no estar importado.

- V1007 validada manualmente en Safari iPhone el 03/12/2026 a las 23:10: selección 01/12 y guardado de X confirmado. RPC autenticado posterior confirma dos marcas vigentes distintas, cada una en su fecha, miércoles sin firma, 24 horas ordinarias y envío bloqueado. Seis comprobaciones adicionales de renderizado con el modelo real y PNG ficticios, canvas simulado: dos imágenes en filas separadas, total ordinario, día pendiente y borrador correctos. No se publican marcas personales. No se han modificado SQL ni Producción.


## Protección de avisos V1001 — 03/12/2026

- Revisada Edge zx-avisos-simulacion V1 de Producción en lectura: motor V4 y fuentes V3. El motor actual puede proponer un aviso de envío semanal si existe algún registro cerrado, aunque no esté verificado el calendario de todos los días. Pruebas carece de Edge de avisos y de horas personales de entrada, salida y comida configuradas; no se han inventado horarios ni copiado configuraciones de otra empresa.
- server/avisos/proteccion_cobertura_v1001.mjs, commit aee21f863eeac56bbcc4e2ddcb30da2f73309309: filtro candidato de solo cálculo; exige cobertura reciente, identidad y empresa coincidentes, sincronización completa, cero pendientes/conflictos, calendario y datos de cada día verificados para informes, documento autorizado y firmas definitivas vigentes en días ordinarios trabajados. No considera las marcas X firmas definitivas. 17 pruebas de función pura y cinco comprobaciones con el motor V4 real obtenido de la Edge, usando entradas ficticias, superadas. Pendiente conectar fuentes de cobertura reales, validar preferencias y horarios y ensayar el planificador. No desplegado, ningún aviso enviado, ninguna modificación de SQL ni de Producción.


## Diagnóstico de avisos V1 — 03/12/2026

- SQL_ESTADO_AVISOS_PRUEBAS_V1.sql, commit cc18a200b0923deb7849a088d3d0559bcfaa0e95. Migración zx_pruebas_estado_avisos_v1 instalada únicamente en Pruebas. RPC de diagnóstico de solo lectura restringido al desarrollador de la empresa de Pruebas, sesión vigente y módulos habilitados; reutiliza las lecturas semanales existentes y el horario personal guardado. Ocho comprobaciones reversibles correctas, incluido rechazo de anon y sesión ausente y ausencia de imágenes de firma en la respuesta. No se crean tablas ni tareas programadas.
- Consulta posterior autenticada: horario de entrada, salida y comida sin configurar, tres jornadas cerradas, 24 horas ordinarias, dos marcas de prueba, cuatro fechas sin registros en el periodo de extras (incluye fin de semana sin confirmar), cero jornadas abiertas. No se acredita sincronización ni calendario completo. La función devuelve avisos_permitidos=false y envio_permitido=false; no emite avisos. Producción comprobada sin esta función. Pendiente acreditar sincronización desde la app, configurar horarios verificados y conectar el filtro de cobertura al planificador real.


## Cotejo de sincronización V1 — 03/12/2026

- SQL_COTEJO_JORNADA_PRUEBAS_V1.sql, commit 769dfcb9d6460d3cd1f077b49b05ad4cfcbdbac5. Migración zx_pruebas_cotejo_jornada_v1 aplicada solo a Pruebas. RPC autenticado de lectura, restringido al desarrollador del piloto, compara identificadores de operación, entrada/salida con precisión de milisegundos, jornada cerrada, fichajes y registro de extra. Alcance limitado a 30/11–03/12, dos eventos sin pausas. Nueve comprobaciones reversibles correctas (coincidencias, alteraciones, jornada ausente, formato y permisos).
- Cotejo posterior usando el archivo original acumulativo ZX-fichaje-2026-12-03.json: tres jornadas coincidentes (30/11, 01/12, 02/12) y 03/12 sin registro. No se publican datos personales. No se permite borrar copias locales ni certificar la sincronización de todo el dispositivo. Producción sin función nueva. No se ha modificado la app local V1001 ni el backend V3123; el código completo de la app local no se ha localizado en los archivos consultados. Falta conectar la cola persistente y el transporte de nuevos fichajes, incluidos descansos, jornadas abiertas y horarios verificados.


## Cola local de cotejo V1001

- Nuevo src/core/fichaje_cola_cotejo_pruebas.mjs, commit 09565c1bbefa26c467b6abf5b49ea74e2b6276c0. Sin sustituir backend.js V3123 ni modificar V1007. Conserva copias por cuenta e identificador en IndexedDB, con transacción de lectura/escritura y rechazo de copia distinta bajo el mismo identificador. No guarda tokens ni borra registros. Cotejo de solo lectura por fecha e identificador, no acredita sincronización del dispositivo. Alcance limitado a 30/11–03/12 y dos eventos sin pausas. Catorce pruebas con dependencias simuladas correctas, incluyendo sesión cambiada, red caída, respuesta incorrecta y reapertura.
- tests/fichaje/cola_cotejo.test.mjs y .github/workflows/test-cola-cotejo.yml, commits 1fd6d9b24ba410b8e54ad8e20e55157ff9183e81 y 646abc83b7a172406109d0547af8d7e57965d274, comprueban el adaptador IndexedDB con emulador y dos conexiones. No son pruebas en Safari real. Pendiente conectar a la aplicación local completa V1001 (no localizada), captura de fichajes nuevos y transporte de escritura autorizado. No desplegado. Sin SQL nuevo ni cambios en datos, sin avisos ni envíos.

- CI 47217227156, job 144649813703, concluido correctamente: siete pruebas de almacenamiento y cola con fake-indexeddb. Se confirma persistencia al reabrir conexiones, duplicados concurrentes y rechazo de modificación, aislamiento y recuperación tras caída de red. No se acredita persistencia en Safari ni escritura remota automática.


## Cotejo local desde V1008 — 03/12/2026

- src/core/fichaje_cotejo_controlador_pruebas.mjs V1001, commit 468f7b9f50f7fc41aa5fc67d3604f4b403d533fd: siete comprobaciones simuladas correctas de conservación explícita, reconexión, sesión cambiada y solicitudes concurrentes. Conecta IndexedDB con RPC de solo lectura existente.
- index.html y firma-pruebas.js V1008, commit ff1eedbc4cde5a002dbd973dc929a6ff763da182: ocho comprobaciones estructurales correctas. Botón de conservación local explícita, cotejo al entrar y al volver la conexión, separación por identidad autenticada y limpieza visual al cerrar sesión. Conserva los archivos originales. Las copias quedan en ese origen de navegador incluso tras cerrar sesión; no acredita sincronización del dispositivo ni escribe jornadas automáticamente. No se ha modificado la app local V1001.
- Preview dpl_6XdA9R11tzrRjHzYYVdcBrT33fXp READY, target null y sin alias; archivos de cola y controlador presentes. V1007 conservada. Pendiente comprobar almacenamiento y reconexión en Safari real; la versión nueva tiene un origen distinto y no comparte el almacenamiento local de otros previews. No hay cambios SQL ni de Producción.

- V1008 validada manualmente en Safari iPhone el 03/12/2026 a las 23:31: selección del JSON acumulativo y conservación local explícita, cotejo de tres coincidencias exactas y una jornada pendiente (03/12). Captura aportada por el usuario. La prueba confirma guardado y lectura local en la sesión actual, no acredita todavía persistencia tras cerrar/reabrir, recuperación real de red ni escritura automática. No se han modificado datos ni Producción en esta comprobación.


## WebKit y recuperación del original V1001 — 03/12/2026

- V1008: ensayo automatizado tests/fichaje/cotejo_webkit.test.mjs y workflow .github/workflows/test-cotejo-webkit.yml, commits 6d7e76f4a2906ad531766465fbd8488a1c80c9c9 y 1c5aab5c28a3dd89ee49774801b953b93f7a2774. Primer intento 47218624140 falló antes de abrir navegador por Ubuntu 26.04 incompatible con Playwright 1.56.1; se fijó Ubuntu 24.04. Segundo ensayo 47218782084, job 144655181020: siete comprobaciones correctas, navegador WebKit real con datos ficticios y RPC interceptadas; cierre de sesión, reapertura completa del perfil, desconexión y reconexión simuladas, recuperación tras error de servidor, aislamiento y cero escrituras. No equivale a comprobar persistencia o reconexión en el iPhone real; primera conservación y cotejo allí ya validados. V1008 sin cambio.
- Localizada publicación original ZX Fichaje Local V1001, https://zx-fichaje-local.vercel.app, despliegue dpl_5jkrRvqvoinkQGYLwrXBgdgLqULm. Recuperados los ocho archivos HTTP completos y cotejadas sus huellas SHA-1 con los UID de los archivos fuente de Vercel (8/8). Conservados en pruebas/fichaje-local/original-v1001/; último commit 9b5df19d390f8580d893678d8df00fe914656d1b. No se han recuperado datos del iPhone ni cambiado su publicación. Almacenamiento real localStorage zx_fichaje_local_real_v1, bloqueo exclusivo Web Locks, exportación JSON y caché de aplicación V1001; CSP connect-src none. El motor local admite pausas y múltiples jornadas en un día, mientras el importador piloto solo admite dos movimientos y una jornada por fecha. Siguiente fase: diseñar transporte de eventos con idempotencia y autorización, conservar formato/clave y original, validar pausas y jornadas abiertas sin extender las restricciones temporales del piloto a Producción. Sin despliegue nuevo, SQL ni cambios en registros.


## Plan de movimientos local V1001 — 03/12/2026

- Nuevo pruebas/fichaje-local/src/core/plan_movimientos_v1001.mjs, commit e331cf4f0cd6dbfe6ffaf4311255d9a01e260fd3. Reutiliza motor.mjs V1001 y estado.mjs V1004 originales recuperados. Función pura de cotejo de prefijo de movimientos por jornada, admite descansos, comidas, jornadas abiertas y varias jornadas por fecha. Solo propone el siguiente movimiento; bloquea divergencias, lecturas incompletas, otra jornada abierta e histórico sin vinculación explícita a cuenta. No convierte las vinculaciones locales en autorización de servidor. No escribe, no elimina copias, no acredita sincronización del dispositivo. Diecinueve comprobaciones directas superadas con datos ficticios y funciones originales.
- Pruebas reproducibles tests/fichaje/plan_movimientos.test.mjs y workflow .github/workflows/test-plan-movimientos.yml, commits 1516dc526a8f1bc26551b8ecd28829b7bd00b146 y 753b57d6ad3c52c108b09c7272d6edc7d3f02862. Pendiente lectura autenticada completa de movimientos y transporte de escritura con reglas laborales verificadas. No se altera el original V1001, ni V1008, ni SQL, ni Producción. Sin despliegue nuevo.

- CI 47220273326, job 144660371386, concluido correctamente. Suite reproducible de Node superada con el motor original y los nuevos casos de conflicto, separación de jornadas y rechazo de Producción.


## Lectura autenticada de movimientos V1 — 03/12/2026

- SQL_HISTORIAL_MOVIMIENTOS_PRUEBAS_V1.sql, commit 0ac3291622f882ef0712d3959f965362d6d2c823. Migración zx_pruebas_historial_movimientos_v1 aplicada únicamente en Pruebas. RPC estable de solo lectura con contexto de sesión vigente, empresa, desarrollador y módulos autorizados. Recupera todas las jornadas propias hasta 366 y 100 movimientos por jornada, conserva microsegundos, verifica orden, identificadores, transiciones y concordancia de cierre. Ante datos incoherentes o límite excedido devuelve cobertura incompleta, nunca un prefijo aparentemente completo. No acredita cobertura del dispositivo, no permite escrituras ni borrar copias. Siete comprobaciones SQL reversibles correctas, incluido rechazo de anon, ausencia de sesión y datos incoherentes. Las pruebas de secuencias con pausas y jornadas abiertas del planificador JS ya se realizaron con datos ficticios; no se ha probado aún la escritura real de tales movimientos.
- Cotejo posterior con la copia original del día 03/12 mediante RPC y plan_movimientos_v1001.mjs: tres jornadas y seis movimientos confirmados; dos movimientos del 03/12 sin vincular; bloqueo ZX_HISTORICO_SIN_VINCULAR, siguiente=null y escritura_permitida=false. Producción comprobada sin esta función. No se ha modificado la app local V1001 ni V1008. Pendiente transporte de escritura, condiciones laborales verificadas y vinculación de nuevos movimientos. Sin despliegue nuevo, no se han importado jornadas ni enviado documentos.


## Candidato de escritura de pausas V1 — 03/12/2026

- Auditoría de rol zx_fichaje_escritura_prueba: NOLOGIN, NOBYPASSRLS, permiso INSERT en fichajes y SELECT en jornadas, sin acceso a contexto de identidad. Membresía postgres SET=false. Ensayo reversible en Supabase Pruebas abortado al SET LOCAL ROLE por denegación de permiso. Verificado después: función no instalada, 3 jornadas, 6 fichajes, 3 extras conservados. No se han ampliado permisos persistentes ni cambiado membresías.
- SQL_PAUSAS_CANDIDATA_PRUEBAS_V1.sql (sql/pendientes), commit 1555d37e471c457a116feda804e0f98036dd8272: candidato SECURITY INVOKER, rol existente, transacción serializable, identidad desde contexto de sesión, bloqueo compartido con importador, comprobación de secuencia y operación previa, reintento exacto. Solo pausas dentro de una jornada abierta del día actual; no admite entrada/salida ni recuperaciones de días previos. No instalar hasta resolver transporte con identidad, permisos mínimos y concurrencia con otros escritores. Respuesta pendiente_commit no equivale a confirmación. Sin grants en el candidato; permisos ficticios solo en CI.
- Base PostgreSQL 17 efímera y pruebas ficticias en tests/fichaje/fixture_pausas_v1.sql y pausas_candidata_v1.test.sql (fc57d80ed778151c19a7a2da795ace64d7c2d2b6 y 3a023514b70d56762970b8130617b054bc2dcb0a), workflow test-pausas-candidata.yml commit 9227901a72140dbedb42d0606eeb83b7c65d4923. No reproduce Auth/RLS completos ni todos los demás escritores. Sin despliegue, SQL instalado ni modificación de Producción o app local V1001.

- CI 47221862736, job 144665908449, PostgreSQL 17: concluido correctamente. Cuatro movimientos de pausa persistidos en fixture, duplicados exactos y reintento tras commit sin nuevas filas, rechazo de transición, hora alterada, previo incorrecto, salida, sesión inválida, otra cuenta, fecha futura y acceso directo desde authenticated. Identidad simulada. No acredita concurrencia con escritores previos ni autoriza instalar la función.


## Pasarela privada de pausas V1 — 03/12/2026

- SQL_PAUSA_TRANSPORTE_CANDIDATA_V1.sql, commit 32082c05bc8862eabaa02d9b871c39671eec0da1. Candidato sin instalar: pasarela SECURITY DEFINER en esquema privado, cuyo propietario debe ser el rol NOLOGIN, NOBYPASSRLS zx_fichaje_escritura_prueba y nunca postgres. Exige transacción serializable, delega en el candidato INVOKER de pausas y conserva sus validaciones. No concede permisos reales ni altera membresías. No se habilita el acceso directo desde el navegador.
- Prueba PostgreSQL 17 aislada tests/fichaje/pausa_transporte_candidata_v1.test.sql (90c89f127bb078b0729b1e2df748599c7edd98de), workflow test-pausa-transporte.yml (69876db714be5502959bbc80307ad4203fed2687), CI 47222343520 job 144667580237: éxito en cinco grupos de comprobaciones. Rol ficticio de transporte sin acceso directo a tablas, contexto de identidad, función interna ni membresía de escritor; rechazo de anon/authenticated, transacción no serializable, sesión falsa y cuenta ajena; escritura de una pausa y reintento tras commit sin duplicados. Auth y permisos de despliegue reales no probados; no demuestra seguridad ante otros escritores concurrentes. Sigue pendiente asignar el propietario restringido por una vía administrativa autorizada sin ampliar privilegios persistentes y validar el transporte autenticado real. No se ha modificado Supabase, V1001, V1008 ni Producción. Entrada y cierre siguen pendientes.


## Cálculo de cierre candidato V1001 — 03/12/2026

- Revisado src/modules/fichaje.js (cabecera V3167 de la rama; no se presume instalado en Producción), funciones calcularEnVivo, segundosEntre, objetivoJornadaSeg, laboralDesdeJornada, crearJornada y sincronizarHorasExtra. Discrepancia detectada: objetivo efectivo 0 de continuación ordinaria puede recuperarse desde config_minutos_dia por compatibilidad antigua. No se modifica la regla en el módulo principal ni se recalculan jornadas históricas.
- server/fichaje/calculo_cierre_candidato_v1001.mjs, commit d92c62475cc202614b0af95bb4e7979947d4303d: calcula cierre a partir de eventos ordenados, valida identidad e identificadores, reutiliza transiciones originales, separa trabajo, descanso y comida con truncamiento por tramo, conserva objetivo y tarifa de snapshot, calcula extras y faltantes. Bloquea objetivo cero ordinario ambiguo, ausencias, extras existentes, precisión superior a milisegundos y secuencias inválidas. No autoriza ni guarda datos. 14 comprobaciones directas ficticias correctas. No se resuelve aún la apertura, autorización real, ni cierre transaccional.
- Suite reproducible tests/fichaje/calculo_cierre_candidato.test.mjs y workflow test-calculo-cierre.yml, commits 6b0ffd65101487149d0dbff17ca792135713dcc7, ce4d09533f1c51325029fa2f8c9ebf86f1188d21 y 5c62259ac8309e9f8a65468edc8ba5e6d24e93b2. Compara cálculo con funciones extraídas del módulo real, usando reloj fijo ficticio; no toca registros reales. Sin despliegues ni cambios en SQL, V1001, V1008 o Producción.


## Cierre transaccional candidato V1001

- Cálculo anterior: CI 47222879690, job 144669466524, 13/13 pruebas correctas. Auditoría de Pruebas: rol de cierre NOLOGIN/NOBYPASSRLS, puede actualizar columnas de totales y guardar extras, pero no insertar fichajes ni consultar contexto de identidad. No se modifican permisos.
- server/fichaje/cierre_transaccional_candidato_v1001.mjs, commit 26c8a2a9bdf938c62b0006ea2635214a64aac047. Candidato sin endpoint, desactivado por defecto. Valida sesión, empresa, rol, operación anterior, jornada abierta del día actual, bloqueo compartido y cálculo histórico del servidor. Una transacción serializable inserta salida, actualiza totales y crea extra si corresponde. No admite importes del cliente ni reemplaza extras anteriores. Solo afirma guardado tras commit; una respuesta perdida obliga a cotejo y no reintenta a ciegas. Pendiente autorización de escritura real, apertura, jornadas adicionales con objetivo cero y convivencia con otros escritores.
- Fixture y prueba real PostgreSQL efímera: tests/fichaje/fixture_cierre_transaccional_v1.sql y cierre_transaccional_candidato.test.mjs, commits e970cbd276b29e7c74f009c8e73cc9844a38f96c y a7d4560f37f98c245028e8cfaffecb4a8fa43e3d. Workflow test-cierre-transaccional.yml commit e622c97541c8b4188491559f5f4a50bf5ebe64ac. Identidad, reloj y permisos adicionales de laboratorio ficticios; no copiar grants al Supabase real. No se ha modificado SQL instalado, datos, V1001, V1008 o Producción.

- CI 47223643985, job 144672101955, PostgreSQL 17: seis grupos de pruebas correctos. Desactivación por defecto, entrada sin totales de cliente, sesión/rol/cuenta/previo/fecha, rollback completo incluso tras insertar extra, commit de las tres escrituras, rechazo de duplicados y respuesta incierta tras commit. No acredita permisos reales, concurrencia con otros escritores ni sincronización en Safari. Sin despliegue.


## Plan de apertura candidato V1001 — 04/12/2026

- Comprobadas referencias reales de GitHub: main app V3677 y fichaje V3168 con query v=3168; rama Pruebas app V3678 y fichaje V3167 con query v=3167. No se modifica ninguno. Reglas de continuación y objetivo pendiente cotejadas con crearJornada y cambioConfiguracionEntreJornadas de main. Pruebas: fecha del servidor 04/12, 3 jornadas, 6 fichajes, 3 extras, ninguna jornada abierta; 0 horarios con entrada/salida configuradas y 0 condiciones de importación del día. No existe solicitudes_laborales en Pruebas; no equivale a certificar ausencia de permisos o bajas. No se revive ese módulo.
- server/fichaje/plan_apertura_candidato_v1001.mjs, commit 64923c4a22252f821f7b7e70061508816ef47ae8. Plan puro, sin escrituras, exige identidad, fecha, condiciones de horario/calendario/ausencias verificadas y recientes, historial propio completo, snapshot laboral de 21 campos y ausencia de conflictos. No admite tarifas ni objetivos enviados por el cliente. Calcula objetivo efectivo, continuación confirmada con objetivo pendiente y cambio de configuración, conserva la precisión en segundos. Bloquea objetivo ordinario cero ambiguo, nocturnidad y fechas anteriores al día actual. No presupone autorización para escribir. El resolver de condiciones y el transporte transaccional siguen pendientes.
- tests/fichaje/plan_apertura_candidato.test.mjs y workflow test-plan-apertura.yml, commits e2f4d4afa29304b38c5b2b01932bfb849837f8c5 y 60361fbbb4df7daaf09d4b204cf62cabb725ad72. 26 comprobaciones directas correctas con datos ficticios. CI 47224374343, job 144674658318, correcto. No se han instalado funciones SQL, cambiado permisos, publicado versiones ni modificado registros reales, V1001, V1008 o Producción.


## Horario personal de Pruebas completado — 04/12/2026

- Recuperadas las condiciones laborales ya facilitadas y el horario personal anteriormente verificado y documentado. Contrastado con lectura de Producción, sin modificarla. Pruebas ya disponía de configuración de empresa, jornada semanal, convenio, vacaciones, asuntos propios y tarifas personales. Se detectó diferencia de vacaciones y asuntos propios en la fila de Producción con horario coincidente; se conservan los valores previamente verificados de Pruebas, sin trasladar datos no confirmados.
- Cambio único de datos (no migración): completados hora_entrada, hora_salida, inicio_comida y fin_comida y actualizado_en en la única fila activa del horario del desarrollador de la empresa de Pruebas. Ensayo previo con rollback; cambio posterior con commit, verificación de una sola fila y comparación de todos los campos restantes sin diferencias. No se crearon tablas ni se modificaron permisos.
- RPC zx_estado_avisos_pruebas_v1 autenticado: entrada_salida_configuradas=true y comida_configurada=true. Avisos y envíos siguen bloqueados por falta de prueba de sincronización, calendario completo y documentos definitivos. Se mantienen 3 jornadas, 6 fichajes y 3 extras, sin modificación del importe. No se considera confirmada la ausencia de permisos o bajas por ausencia de registros. Pendiente cotejar calendario/ausencias y habilitar transporte de escritura de forma segura. V1001, V1008 y Producción intactas.


## Calendario oficial en diagnóstico V2 — 04/12/2026

- Comparadas las 14 fechas de 2026 y sus ámbitos en las bases de Pruebas y Producción, y contrastadas con la publicación de la Comunidad de Madrid (Decreto 75/2025 y resolución local de 02/12/2025, con actualización posterior): https://www.comunidad.madrid/empleo/calendario-laboral-comunidad-madrid-municipios. Las 12 fiestas generales y las dos locales de Alcalá de Henares coinciden. No se modifica la tabla festivos.
- SQL_ESTADO_AVISOS_CALENDARIO_V2.sql, commit f1893fa48aef59b12dbea7589abdb5fc6798c2a2, migración zx_pruebas_estado_avisos_calendario_v2 aplicada solo a Pruebas. Reemplazo localizado de la función privada existente, sin crear tablas ni duplicar RPC; se conservan permisos y contrato V1. Verifica año, ámbito, fechas completas, duplicados, flags y localidad del horario. Referencia oficial limitada a Madrid/Alcalá y 2026; no acredita años siguientes o periodos que crucen año. Seis comprobaciones reversibles correctas, incluyendo fecha alterada, festivo no verificado, ámbito erróneo y rechazo de anon. Consulta autenticada posterior: calendario_completo_verificado=true, festivo_hoy=false el 04/12/2026, horario completo. Ausencias_verificadas=false, sincronizacion_verificada=false y avisos/envíos desactivados. Producción sin función de Pruebas. Sin cambios en app V1001/V1008, jornadas o permisos. Pendiente fuente autorizada de ausencias, no restaurar módulos retirados ni confundir derecho anual de vacaciones con ausencia efectiva.


## Ausencias históricas en diagnóstico V3 — 04/12/2026

- Auditoría: Pruebas dispone de condiciones_importacion, con última revisión verificada para tres fechas del piloto. Producción tiene solicitudes_laborales sin filas; no se considera fuente de confirmación de ausencias ni se reactiva el módulo retirado. No se copian registros ni se crean tablas.
- SQL_ESTADO_AVISOS_AUSENCIAS_V3.sql, commit 3b5f36796ecad8803e026d059196affe0735d7cf; migración zx_pruebas_estado_avisos_ausencias_v3 aplicada solo a Pruebas. Reemplazo localizado del diagnóstico privado existente, conserva RPC V1 y permisos. Reutiliza evidencia de última revisión, huella exacta y cotejo de jornada/fichajes/extras. Alcance histórico piloto 30/11–03/12; no prueba ausencia actual ni calendario personal futuro. No expone huellas ni identificadores en respuesta.
- Primer ensayo reversible detectó alias SQL ambiguo, corregido; segundo intento de fixture no respetó CHECK de condiciones_importacion, corregido usando revisión nueva pendiente válida. Seis comprobaciones reversibles posteriores correctas (base, revisión pendiente, huella, hora modificada, recuperación de base y rechazo de anon). Verificación posterior autenticada: tres días históricos confirmados, 03/12 y 04/12 pendientes, futuras fechas no verificadas. Calendario y horario siguen verificados; ausencias actuales, sincronización y envíos deshabilitados. Datos reales intactos: 3 jornadas, 6 fichajes, 3 extras, 134,50 EUR. Producción no modificada. Pendiente fuente de condiciones actuales y autorización real del transporte, así como confirmación pendiente de la copia del 03/12. Sin cambios en V1001 ni V1008.


## Ensayo real reversible del rol de pausas — 04/12/2026

- Auditoría PostgreSQL 17.12 de Pruebas: rol de importación LOGIN solo permite jornadas cerradas históricas verificadas, no apertura/cierre en curso. Roles escritor/cierre NOLOGIN y NOBYPASSRLS, permisos separados; no son intercambiables. Confirmada capacidad administrativa existente ADMIN sobre escritor y ausencia de SET. Documentación PostgreSQL 17 GRANT/SET ROLE consultada. Ensayo de GRANT temporal SET TRUE, INHERIT FALSE, ADMIN FALSE a postgres dentro de transacción con ROLLBACK: correcto, no deja membresía adicional.
- tests/fichaje/pausas_reversibles_supabase_v1.sql, commit 92376a787ec2e957b5180b821ab2477155856a1a: prueba de candidato SQL existente dentro de una única transacción SERIALIZABLE con fixture ficticio de jornada abierta y contexto Auth de Pruebas simulado mediante claims de sesión existente, grants temporales y rol real restringido. Diez comprobaciones correctas, pausas, comida, repetición exacta, conflictos, movimiento anterior, rechazo de salida, sesión inválida y acceso directo authenticated. ROLLBACK completo de filas, función y grants; las secuencias de identidad pueden haber avanzado, sin renumerar registros. Verificado de nuevo: 3 jornadas, 6 fichajes, 3 extras, 134,50 EUR, sin SET adicional, sin EXECUTE de contexto para escritor y sin función instalada. No se conceden permisos persistentes. No es prueba de transporte HTTP ni de concurrencia real. Pendiente pasarela privada de propietario restringido y autorización real del servidor, apertura/cierre, condiciones actuales. Producción y app V1001/V1008 sin cambios.


## Pasarela privada ensayada en Supabase — 04/12/2026

- Ensayo reversible tests/fichaje/pasarela_pausas_reversible_supabase_v1.sql, commit 5a783fcbcb804514f57a5030c8c6f26c47d2baed, reutiliza candidatos de pausa y pasarela existentes sin alterar sus fuentes. En transacción SERIALIZABLE se asigna temporalmente el propietario NOLOGIN/NOBYPASSRLS al escritor, se retira CREATE del esquema y se concede únicamente EXECUTE al rol lector existente como llamador de ensayo. El primer intento falló por permiso de ejecución tras cambiar propietario; corregido concediendo EXECUTE desde el propietario restringido. No se convierte al lector en escritor permanente ni se usa su credencial en una nueva publicación.
- Ensayo correcto: el llamador no puede insertar directamente ni llamar al motor interno ni asumir el rol escritor; la pasarela rechaza sesión falsa y transición inválida, registra cuatro movimientos ficticios y reconoce repetición exacta; el rol de llamada se restaura. Acceso anon/authenticated rechazado. Contexto de sesión real simulado mediante claims, sin HTTP ni prueba de concurrencia. Rollback de funciones, filas y privilegios. Comprobación posterior de datos y permisos originales (3 jornadas, 6 fichajes, 3 extras, 134,50 EUR; sin SET, CREATE, acceso a contexto nuevo ni INSERT para lector; funciones ausentes). Las secuencias pueden haber avanzado. Pendiente diseño de credencial exclusiva de transporte, comprobación de concurrencia y autorización actual de apertura/cierre. No se modifica Producción ni se publica app nueva.


## Transporte privado de pausas candidato V1001 — 04/12/2026

- Nuevo server/fichaje/transporte_pausas_candidato_v1001.mjs V1001, commit 29157ba73ef75ab6f1c553029d9d6f12c80a2102. No sustituye transporte_recuperacion_v1001.mjs ni modifica las apps. Reutiliza el verificador Auth del importador y delega en la pasarela privada ya ensayada. Desactivado por defecto; exige current_user y session_user iguales al rol exclusivo propuesto zx_fichaje_transporte_prueba, sin reutilizar credenciales de lectura/importación. Petición limitada a identificadores de operación/jornada/previo, tipo de pausa y fecha exacta; no acepta identidad ni totales del cliente. Claims locales a la transacción serializable, SQL parametrizado, timeouts, rollback de errores, coincidencia de respuesta y éxito solo tras commit. Ante commit incierto exige cotejo, sin reintento automático.
- tests/fichaje/transporte_pausas_candidato.test.mjs, commit 2e6bda580344935c8b535e78fc2521943aa14609: 19/19 comprobaciones ejecutadas directamente con el código real y dependencias simuladas (Auth/SQL), sin datos de usuarios. No equivalen a ejecución HTTP con Supabase. Consultado estado real: rol exclusivo todavía inexistente, pasarela no instalada, 3 jornadas y 6 fichajes. V1008 y sus query strings comprobados, sin modificaciones. Pendiente crear autorización exclusiva restringida, probar concurrencia real y conexión HTTP; apertura/cierre y recuperación de días anteriores siguen pendientes. No se crean roles ni se amplían permisos en este paso, no se despliega versión, no se altera Producción.


## Autorización exclusiva de pausas instalada e inactiva — 04/12/2026

- Ensayo real reversible tests/fichaje/transporte_exclusivo_reversible_supabase_v1.sql, commit 74193c40317485510e918cca25e5794e2f453db6. Primer intento abortó por sustitución incorrecta de delimitadores SQL en el generador JS, corregida sin alterar la base. Segundo ensayo correcto: rol exclusivo NOLOGIN sin membresías de otros roles, sin privilegios directos sobre relaciones auditadas, única función privada accesible, cuatro pausas ficticias y repetición exacta; rechazo de sesión falsa, acceso directo y transición inválida. Rollback completo; secuencias pueden haber avanzado. Claims simulados; no prueba de conexión HTTP.
- SQL_AUTORIZACION_PAUSAS_INACTIVA_V1.sql, commit e5255ba98dee0b415a1167763bd3d2ac93b1a7ed, ensayo de instalación reversible correcto y migración zx_pruebas_autorizacion_pausas_inactiva_v1 aplicada únicamente a Pruebas. Instala los dos candidatos existentes sin duplicar motor, nuevo rol zx_fichaje_transporte_prueba NOLOGIN/NOBYPASSRLS, PASSWORD NULL, límite 2 conexiones, EXECUTE exclusivo sobre pasarela con propietario escritor restringido. Concede al escritor solo los permisos internos de contexto/motor necesarios para la pasarela. Retirados CREATE y SET administrativos temporales; no se concede escritura directa al transporte, ni acceso a anon/authenticated/service_role, lector o importador. Verificación posterior: cero relaciones accesibles en esquemas auditados, una función privada ejecutable, acceso interno falso, login falso, SET postgres falso, CREATE escritor falso. Asesor de seguridad: dos avisos generales (INFO/WARN), ninguno relacionado con las funciones o rol nuevos. Datos conservados: 3 jornadas, 6 fichajes, 3 extras, 134,50 EUR. Producción comprobada sin rol ni pasarela. No existe contraseña ni endpoint desplegado, así que las escrituras automáticas permanecen desactivadas. Pendientes: aprovisionamiento seguro de credencial exclusiva, concurrencia real y conexión HTTP, apertura/cierre y condiciones actuales. V1001/V1008 intactas.


## Diagnóstico de conexión exclusiva de pausas V1001

- API nueva api/fichaje/diagnostico-conexion-pausas-v1001.mjs, commit b72cc883099804bc79c8d8821d1c1e8d3021f24f. Exclusivamente GET, Preview, TLS con CA y hostname verificados, conexión como rol exclusivo, transacción READ ONLY y ROLLBACK. Comprueba identidad de rol, permiso único de pasarela y ausencia de acceso directo a tablas de fichaje. No invoca pasarela ni escribe. Respuesta mínima sin detalles ni secretos. tests/fichaje/diagnostico_conexion_pausas.test.mjs, commit 2989c360acc79d796674fd81c2abf9ba34004daf: diez pruebas correctas con dependencias simuladas. Sin despliegue.
- Auditoría real del rol: una única función privada ejecutable, no se localizaron otras funciones públicas/privadas de aplicación accesibles en la consulta. Proyecto Vercel de Pruebas confirmado con protección SSO; V1008 no modificado. Intentos de aprovisionamiento de credencial exclusiva no completados en Supabase; ensayo reversible con un valor ficticio SCRAM correcto, sin acreditar conexión real. No se divulgan credenciales ni se guardan en GitHub. Variable sensible de Preview ZX_FICHAJE_DB_TRANSPORTE_PAUSAS creada y sustituida por marcador inactivo (no válido como contraseña); rol confirmado NOLOGIN y PASSWORD NULL mediante operación de limpieza. Pasarela instalada pero sin acceso de conexión. Datos conservados: 3 jornadas, 6 fichajes, 3 extras, 134,50 EUR. Producción sin cambios.
- Bloqueo: hace falta aprovisionamiento seguro de la contraseña del rol exclusivo y del secreto de Vercel; no reutilizar credenciales existentes ni habilitar permisos amplios. Después, publicar diagnóstico protegido, comprobar conexión real de solo lectura y concurrencia antes de habilitar transporte de escritura. Sin confirmación de conexión HTTP real ni de sincronización.


## Concurrencia de pausas V1001 — 04/12/2026

- Investigada la preparación de credencial: las consultas con resultado antes de COMMIT y la alteración reversible del rol funcionan. PostgreSQL también acepta generar una contraseña aleatoria y cifrarla con SCRAM en ensayo reversible sin devolver el secreto. La operación de guardar la credencial y retornar el secreto para su configuración en Vercel volvió a fallar sin causa clasificada. No se repite ese procedimiento ni se intenta saltar la restricción del conector. Limpieza confirmada mediante NOLOGIN PASSWORD NULL; variable de Preview sigue deshabilitada. Pendiente aprovisionamiento por canal seguro autorizado. No se despliega endpoint ni se activa escritura.
- tests/fichaje/pausas_concurrencia_candidata.test.mjs, commit 21604afb9b58dd822a0c0ab0d5594b3f5d80be21; workflow test-concurrencia-pausas.yml commit d78ebe51a5366d775119ad592e58c9f61da12688. CI 47229694258, job 144693198767: éxito en PostgreSQL 17 aislado con dos conexiones reales y datos ficticios. Repite cinco grupos anteriores de pasarela y supera cinco grupos adicionales: bloqueo de movimientos simultáneos de la misma cuenta, independencia de bloqueos para otra cuenta, rechazo de transacción con snapshot anterior (40001), reintento exacto desde otra conexión sin duplicados y recuperación tras cotejo de predecesor. No acredita otros escritores que no respeten el contrato ni transporte HTTP real.
- Sin cambios funcionales en la base de Pruebas salvo operación de limpieza de contraseña, rol sigue NOLOGIN. Producción y apps V1001/V1008 intactas. Pendientes: credencial de conexión exclusiva, apertura/cierre con condiciones actuales y sincronización de extremo a extremo.


## Apertura transaccional candidata V1001 — 04/12/2026

- Versiones GitHub verificadas: main app/index V3677, fichaje V3168 query v=3168&build=20261128piloto; rama Pruebas app/index V3678, fichaje V3167 query v=3167&build=20261128c. Sin modificaciones. Auditoría real Pruebas: horario y calendario disponibles, config_control_fichaje y solicitudes_laborales ausentes, tarifa nocturna personal NULL, jornadas históricas con límite jornada 0 y nocturna NULL. No se asignan valores ficticios al resolver real. No existe rol de apertura específico; se conserva separación de permisos.
- server/fichaje/apertura_transaccional_candidato_v1001.mjs V1001, commit 0d246efed9528391b35414598324024985609fe7. Candidato desactivado sin endpoint, reutiliza plan_apertura, verifica identidad, usa transacción serializable, bloqueo común con pausas/importación/cierre, consulta contexto de servidor dentro de la transacción, comprueba jornada abierta y UUID reutilizados, inserta snapshot en jornada y entrada vinculada, confirma solo tras COMMIT. Ante fallo revierte ambas filas; ante respuesta de commit perdida exige cotejo. El adaptador de condiciones reales y rol restringido de apertura aún no existen. No habilitar ni usar como prueba de autorización real.
- Fixture CI tests/fichaje/fixture_apertura_transaccional_v1.sql commit 9eef32d9eb9357fca6787987a017c5f6c78b3741 y prueba apertura_transaccional_candidata.test.mjs commit 260fcdaf5c34de6c372b43c752022136e843f9bf; workflow test-apertura-transaccional.yml commit 621aad714a314d44d785e72121339ffa5065d13d. CI 47230332486 job 144695408838, PostgreSQL 17: seis grupos correctos, identidad/rol simulado, condiciones laborales ficticias, rollback tras entrada, commit de jornada y entrada, rechazo de duplicados y UUID de otra cuenta, confirmación incierta sin duplicar. No prueba permisos ni condiciones reales. Sin modificación de base de datos, producción, apps ni avisos. Sigue pendiente credencial exclusiva de transporte, fuente de ausencias, resolver de condiciones actuales, y prueba completa de apertura/pausas/cierre con permisos reales.


## Ciclo completo de jornada candidato V1001 — 04/12/2026

- Fixture tests/fichaje/fixture_ciclo_jornada_v1.sql commit b6c74f97358c966db7599a4638cfe2b27a3b8f2b, test ciclo_jornada_candidato.test.mjs commit 774ebf365295a8c3f409e3eb98cdca8291eaf7e2 y workflow test-ciclo-jornada.yml commit d37ec56857d3dda2a3793b8d89da6dc8c5b726bd. CI 47230787088, job 144697007714, PostgreSQL 17 aislado: seis grupos correctos. Reutiliza apertura, transporte privado de pausas y cierre sin modificar los componentes. Conexión real de laboratorio bajo rol de transporte exclusivo; apertura y cierre mediante roles simulados, condiciones y Auth ficticios, reloj fijado en copia efímera SQL de pausas y consulta de cierre, nunca en Supabase. Verifica entrada, respuesta perdida tras commit de pausa, reintento exacto, rechazo de predecesor erróneo y salida durante descanso, cuatro movimientos de pausa/comida, cierre y conservación sin duplicados. Jornada ficticia 08:00–18:00 Madrid, 15 min descanso, 60 min comida, 8 h 45 min trabajadas, 8 h ordinarias, 45 min extra a 15 EUR/h, 11,25 EUR; exactamente 1 jornada, 6 fichajes, 1 extra pendiente. No prueba conexión Vercel/Supabase ni permisos reales de apertura/cierre o sincronización iPhone. No se ha modificado la base real, apps ni Producción. Bloqueo de credencial exclusiva y resolver de condiciones actuales pendientes.


## Coordinador de movimientos candidato V1001 — 04/12/2026

- Nuevo pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs V1001, commit a210cc21bdcbe12a24bb86664bd60e3709b782e4, sin reemplazar archivos actuales. Reutiliza el plan de prefijos y las formas de petición de apertura, pausa y cierre existentes; exige sesión de Pruebas, lectura reciente del historial, vinculación de cada evento, y movimiento anterior confirmado. Procesa una única operación por ejecución, vuelve a leer antes de confirmar, conserva datos locales incluso tras cotejo y no da por sincronizado el dispositivo. Sin conexión, sesión cambiada, histórico sin vincular, divergencia, precisión no admitida, continuación sin confirmación o fecha anterior bloquean transmisión. Por defecto desactivado; no incluye adaptadores de almacenamiento/captura, sesión o HTTP de escritura reales.
- tests/fichaje/coordinador_movimientos.test.mjs commit 94a64cbdefb6787b5d36a8f02f1e0f107077c69f y workflow test-coordinador-movimientos.yml commit 1d2ff24e53a17b487226066c7843d25619185b70. CI 47278379721 job 144857622523: 13/13 pruebas correctas con historial y red simulados. Ciclo de seis movimientos, pérdida de respuesta, respuesta afirmativa sin persistencia, desconexión, concurrencia de llamadas, otra cuenta y continuación protegidos. No es sincronización real, no se ha desplegado ni modificado Supabase, aplicación local ni V1008. Pendiente credencial segura, autorización de apertura/cierre, resolver condiciones/ausencias, almacenamiento vinculado desde captura y recuperación de días anteriores con pausas, adaptadores HTTP y validación iPhone. No enviar avisos ni documentos hasta verificar cobertura.


## Registro local vinculado candidato V1001 — 04/12/2026

- Nuevo pruebas/fichaje-local/src/core/registro_vinculado_v1001.mjs V1001, commit 78a14d134dbdb6363bea842f45b36b27f3a60dd5. Sin sustituciones de archivos ni cambios de versiones instaladas. Almacén IndexedDB propio de capturas vinculadas (no duplica ni modifica las copias históricas de cotejo). Primera lectura completa, reciente y autorizada del historial propio; no atribuye movimientos antiguos a una cuenta ni reemplaza un registro ya inicializado. Captura movimiento y vínculo de identidad en una misma transacción readwrite, conserva IDs y fecha exacta, usa motor original y planificador, bloquea fechas anteriores/iguales al último movimiento, transiciones inválidas y cambios de sesión; separa empresa, usuario y propietario. No guarda tokens ni declara confirmación del servidor. Una sesión previamente inicializada puede guardar offline mientras el adaptador de sesión siga disponible. No se ha conectado todavía al origen instalado ni al adaptador Auth real; el acceso offline tras reiniciar sin sesión válida queda pendiente. No migra ni borra el localStorage original.
- tests/fichaje/registro_vinculado.test.mjs commit 1ca9c6a5f0d9c78a30e2c3d14bb5901a272cdaf7 y workflow test-registro-vinculado.yml commit e6aa1b5db13ace8ef970e2b73d0097352aadadf3. CI 47280576610 job 144864898045: 13/13 correctas, IndexedDB simulado mediante fake-indexeddb 6.2.4. Cubre seis movimientos offline, reapertura del registro, nueva sesión, dos instancias concurrentes, separación de cuentas, historial de partida, reloj y protección de datos. No equivale a persistencia real iPhone/WebKit ni a sincronización. Pendiente prueba de navegador, conexión a coordinador, autorización de servidor, condiciones/ausencias y tratamiento seguro del histórico provisional del dispositivo. Producción, Supabase y apps existentes intactos.


## Registro vinculado WebKit V1001 — 04/12/2026

- Nueva prueba tests/fichaje/registro_vinculado_webkit.test.mjs, commit e7660944c555d03f0cabe05956f7aeefa54eac92; workflow test-registro-vinculado-webkit.yml, commit f957e16d1919307123ed5eaa79a45968c7ccbd65. CI 47280971564, job 144866189859. Prueba de laboratorio con perfil persistente WebKit, registro vinculado y coordinador reales, sesión/historial/reloj ficticios y escrituras remotas desactivadas. Comprueba seis movimientos offline, cierre y reapertura de perfil sin JSON, lectura de pendientes, separación de cuentas, dos pestañas concurrentes y conservación de localStorage original. Resultado confirmado: cinco grupos correctos, job 144866189859 finalizado success; IndexedDB real de WebKit de escritorio, perfil persistente, datos y sesión ficticios. No implica prueba de iPhone físico ni publicación PWA. No se modifican archivos instalados. main app/index V3677 y fichaje V3168 query v=3168&build=20261128piloto; rama Pruebas V3678/V3167 query v=3167&build=20261128c, comprobados de nuevo. No se modifica Supabase ni Producción.


## Adaptador de historial autenticado candidato V1001 — 04/12/2026

- Nuevo pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs V1001, creación 4ab703d0329f68ba555a19f883134a91127239b8 y correcciones a6e98e48ab69e40b1bcb66d72ed21bdfbc8f2c10 / bcb08d71c0527b822437d294108060b9eca0669b. Reutiliza RPC zx_historial_movimientos_pruebas_v1 existente; sesión y RPC inyectados. Comprueba propietario, empresa, usuario, cobertura, flags de solo lectura y caducidad; conserva precisión de microsegundos. No guarda tokens ni concede escritura. Bloquea una generación de sesión si cambia el usuario devuelto, hasta nueva sesión. No sustituye código instalado ni crea nuevas tablas o RPC.
- Prueba tests/fichaje/adaptador_historial_pruebas.test.mjs última revisión 31ad03889647d5abe0827a4ff3a7241d97ddecb1, workflow test-adaptador-historial.yml 2b0eb9cd0e45458996eabe6c3512bfb5782011e8. CI 47282107949, job 144869938360: 13/13 correctas. Comprobación adicional con respuesta real de Supabase Pruebas mediante transacción READ ONLY y claims simulados de sesión existente: tres jornadas y seis movimientos confirmados por planificador, sin escrituras ni borrado; primer ensayo de adaptador rechazó formato textual no ISO del reloj SQL auxiliar, corregido formateando únicamente dicho reloj de ensayo (no se modifica RPC ni validador). No se publican datos personales ni huellas. No acredita conexión HTTP real desde la app. Pendientes: conectar adaptador al acceso actual y almacenamiento del dispositivo, resolver credencial exclusiva y permisos de apertura/cierre, condiciones actuales/ausencias y recuperación histórica. Producción y apps existentes intactas.
