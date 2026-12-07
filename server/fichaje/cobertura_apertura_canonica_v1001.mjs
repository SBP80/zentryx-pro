// Fuente privada para crearLectorContextoApertura, solo en Zentryx PRO Pruebas.
const CALENDARIO_PILOTO = {pais: "España", comunidad: "Madrid", provincia: "Madrid", localidad: "Alcalá de Henares"};

function sinVerificar() {
  const codigo = "ZX_CONDICIONES_NO_VERIFICADAS";
  throw Object.assign(Error(codigo), {codigo});
}

// Acreditar la cobertura de la fuente por cuenta y fecha es una decisión del servidor.
// La instalación deja el registro vacío y esa ausencia de filas no acredita el día.
export function crearLectorCoberturaCanonica({acreditarAusencias} = {}) {
  return async function leerCoberturaLaboral(db, alcance, {identidad, empresa, horario}) {
    if (typeof acreditarAusencias !== "function" || horario.laboral_meta?.hereda_calendario !== true ||
        !Object.entries(CALENDARIO_PILOTO).every(([campo, valor]) => empresa.laboral?.[campo] === valor)) {
      sinVerificar();
    }
    const acreditacion = await acreditarAusencias(db, alcance);
    if (acreditacion?.ausencias_completas !== true ||
        !Object.keys(alcance).every(campo => acreditacion[campo] === alcance[campo])) {
      sinVerificar();
    }

    let lectura;
    try {
      const {rows} = await db.query("SELECT zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1($1::date) AS lectura",
        [alcance.fecha]);
      lectura = rows[0]?.lectura;
    } catch (error) {
      // También cubre instalación ausente o incompleta. Los errores de permisos se conservan.
      if (["42883", "42P01", "42703", "3F000"].includes(error?.code)) sinVerificar();
      throw error;
    }

    if (!lectura || !Object.keys(alcance).every(campo => lectura[campo] === alcance[campo]) ||
        lectura.propietario !== identidad.propietario || lectura.sesion_id !== identidad.sesion_id ||
        lectura.calendario_completo !== true || typeof lectura.festivo !== "boolean" ||
        lectura.intervalos_verificados !== true || lectura.sin_solicitudes_aplicables !== true ||
        lectura.controles?.length !== 1 || lectura.controles[0]?.descanso_max == null) {
      sinVerificar();
    }
    return {...alcance, controles: lectura.controles, ausencias: [], ausencias_completas: true,
      calendario_completo: true, festivo: lectura.festivo};
  };
}
