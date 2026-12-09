#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
origen=sql/pruebas/SQL_HISTORIAL_MOVIMIENTOS_PRUEBAS_V1.sql
candidato=sql/pendientes/SQL_HISTORIAL_PROPIO_TRABAJADORES_PRUEBAS_V1.sql
carpeta=$(mktemp -d)
contenedor=''
limpiar() {
  if [[ -n "$contenedor" ]]; then docker rm -f "$contenedor" >/dev/null; fi
  rm -r "$carpeta"
}
trap limpiar EXIT

# Solo sockets del contenedor desechable, sin puertos, red ni credenciales remotas.
contenedor=$(docker run --detach --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=zx_fixture_admin \
  -e POSTGRES_DB=zx_historial_test postgres:17)

for intento in {1..30}; do
  if docker exec "$contenedor" pg_isready -h 127.0.0.1 -U zx_fixture_admin -d zx_historial_test >/dev/null; then break; fi
  sleep 1
done
docker exec "$contenedor" pg_isready -h 127.0.0.1 -U zx_fixture_admin -d zx_historial_test

psql_local() {
  docker exec --interactive "$contenedor" psql -X -v ON_ERROR_STOP=1 -U "$1" -d zx_historial_test "${@:2}"
}
psql_local zx_fixture_admin < tests/fichaje/fixture_historial_propio_v1.sql
psql_local postgres < "$origen"
psql_local postgres <<'SQL'
GRANT EXECUTE ON FUNCTION public.zx_historial_movimientos_pruebas_v1(), zx_rls_privado.historial_movimientos_pruebas_v1()
  TO zx_fichaje_apertura_prueba;
SQL

if psql_local postgres < "$candidato" > "$carpeta/rechazo.log" 2>&1 ||
   ! grep -Fq 'ZX destino exclusivo de Pruebas no acreditado' "$carpeta/rechazo.log"; then
  cat "$carpeta/rechazo.log"
  exit 1
fi
printf '%s\n' 'OK rechazo sin identificación expresa de Pruebas'

sed 's/^-- SET LOCAL zx_fichaje.proyecto_pruebas/SET LOCAL zx_fichaje.proyecto_pruebas/' "$candidato" > "$carpeta/ensayo.sql"
sed '/^BEGIN;$/a ALTER FUNCTION zx_rls_privado.historial_movimientos_pruebas_v1() RESET TimeZone;' \
  "$carpeta/ensayo.sql" > "$carpeta/catalogo_distinto.sql"
if psql_local postgres < "$carpeta/catalogo_distinto.sql" > "$carpeta/rechazo.log" 2>&1 ||
   ! grep -Fq 'ZX historial V1007 instalado distinto del validado' "$carpeta/rechazo.log"; then
  cat "$carpeta/rechazo.log"
  exit 1
fi
printf '%s\n' 'OK rechazo de un catálogo con distinta configuración de V1007'

sed 's/^ROLLBACK;$/COMMIT;/' "$carpeta/ensayo.sql" > "$carpeta/instalacion.sql"
cp tests/fichaje/historial_propio_pruebas.test.sql "$carpeta/"
docker cp "$carpeta/." "$contenedor:/tmp/zx_historial_test"
psql_local postgres -f /tmp/zx_historial_test/historial_propio_pruebas.test.sql
