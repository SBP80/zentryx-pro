# Vehículos - evidencia de permisos restringidos V1001
Fecha: 2026-11-29. Rama: pruebas-transferencia-atomica-v1001.
Base: app/index V3688; producción comprobada V3677.
## Verificación ejecutada
PostgreSQL 17.12 de Supabase de pruebas, no producción.
Se reprodujeron las tres tablas de vehículos según el fixture guardado; los usuarios
de prueba se crearon en un esquema aislado, sin leer ni modificar usuarios reales.
Se usó la función SQL privada guardada (blob e4f7d7ac84e5e476ea4f36db15ad9286d705892d).
El rol temporal reprodujo las concesiones y políticas del ensayo
`tests/informes/vehiculos_servicio_postgres.mjs` (blob ef245fdaeabac24e26ed8b18d6ce13e43426a7da).
El primer intento no pudo adoptar el rol por las reglas de membresía de PostgreSQL.
En el segundo se concedió SET exclusivamente sobre el rol ficticio, dentro de la
misma transacción reversible, y se comprobó current_user antes de operar.
## Resultado: 6 comprobaciones superadas
- Bloqueo FOR SHARE del destinatario permitido.
- Edición de su id denegada.
- Edición de su nombre denegada.
- Transferencia SQL privada con el rol restringido correcta.
- Reintento devuelve el mismo uso, con una sola transferencia.
- Un solo uso abierto por vehículo.
ROLLBACK verificado: esquemas, rol y tablas ficticias retirados.
## Pendientes
El conector de GitHub no devuelve estados ni ejecuciones para el último commit de
CI; por tanto, la prueba de Node con PostgreSQL, el bloqueo simultáneo observado
entre conexiones y la desconexión real antes de COMMIT siguen sin confirmar.
La autenticación real, las operaciones de mandos sobre vehículos de otros
responsables, los avisos y la auditoría tampoco están validados. No publicar
este candidato ni alterar producción. No ejecutar el SQL de pruebas allí.
