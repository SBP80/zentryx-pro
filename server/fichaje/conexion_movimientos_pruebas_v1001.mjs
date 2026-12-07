// Composición privada del piloto. Quien la integre debe separar las tres conexiones de servidor.
import {crearAperturaCandidata} from "./apertura_transaccional_candidato_v1001.mjs";
import {crearCierreCandidato} from "./cierre_transaccional_candidato_v1001.mjs";
import {crearLectorCoberturaCanonica} from "./cobertura_apertura_canonica_v1001.mjs";
import {crearLectorContextoApertura} from "./contexto_apertura_pruebas_v1001.mjs";
import {crearTransportePausas} from "./transporte_pausas_candidato_v1001.mjs";
import {crearVerificador} from "./transporte_recuperacion_v1001.mjs";

export function crearConexionMovimientosPruebas({auth, conectarApertura, conectarPausas, conectarCierre,
  acreditarAusencias, habilitar = false}) {
  if (typeof acreditarAusencias !== "function" || new Set([conectarApertura, conectarPausas, conectarCierre]).size !== 3) {
    throw new TypeError("ZX_DEPENDENCIAS_INVALIDAS");
  }
  const verificar = crearVerificador(auth);
  const leerCoberturaLaboral = crearLectorCoberturaCanonica({acreditarAusencias});
  const leerContexto = crearLectorContextoApertura({leerCoberturaLaboral, cotejarHistorialConRls: true, rolAcotado: true});
  const activo = habilitar === true;
  return Object.freeze({
    apertura: crearAperturaCandidata({verificar, conectar: conectarApertura, leerContexto, rolAcotado: true, habilitar: activo}),
    pausas: crearTransportePausas({...auth, conectar: conectarPausas, habilitar: activo}),
    cierre: crearCierreCandidato({verificar, conectar: conectarCierre, rolAcotado: true, habilitar: activo})
  });
}
