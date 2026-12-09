import {crearAccesoHistorialPropioPruebas} from "../src/core/acceso_historial_pruebas_v1007.mjs";
import {crearAdaptadorHistorialPropio} from "../src/core/adaptador_historial_pruebas_v1001.mjs";
import {tipos} from "../original-v1001/motor.mjs";
import {clavePublica} from "./config.mjs";

const formulario = document.querySelector("#acceso");
const correo = document.querySelector("#correo");
const clave = document.querySelector("#clave");
const aviso = document.querySelector("#aviso");
const entrar = document.querySelector("#entrar");
const salir = document.querySelector("#salir");
const historial = document.querySelector("#historial");
const jornadas = document.querySelector("#jornadas");
const horaMadrid = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit"
});

function elemento(etiqueta, texto) {
  const nodo = document.createElement(etiqueta);
  nodo.textContent = texto;
  return nodo;
}

function mostrarJornadas(registros) {
  for (const jornada of [...registros].reverse()) {
    const articulo = document.createElement("article");
    articulo.append(elemento("h3", jornada.fecha.split("-").reverse().join("/")));
    const movimientos = document.createElement("ul");
    for (const evento of jornada.eventos) {
      movimientos.append(elemento("li", `${tipos[evento.tipo]} · ${horaMadrid.format(new Date(evento.fecha))}`));
    }
    articulo.append(movimientos);
    jornadas.append(articulo);
  }
  if (registros.length === 0) jornadas.append(elemento("p", "Todavía no hay jornadas."));
  historial.hidden = false;
}

try {
  const acceso = crearAccesoHistorialPropioPruebas({clavePublica});
  let intento = 0;
  let vigilancia = null;

  function cerrar(mensaje) {
    intento++;
    acceso.cerrarLocal();
    clearInterval(vigilancia);
    jornadas.replaceChildren();
    historial.hidden = true;
    salir.hidden = true;
    formulario.hidden = false;
    formulario.reset();
    entrar.disabled = false;
    aviso.textContent = mensaje;
  }

  formulario.addEventListener("submit", async evento => {
    evento.preventDefault();
    if (entrar.disabled) return;
    const actual = ++intento;
    const contrasena = clave.value;
    clave.value = "";
    entrar.disabled = true;
    salir.hidden = false;
    aviso.textContent = "Consultando historial…";

    try {
      await acceso.entrar(correo.value, contrasena);
      if (intento !== actual) return;
      const adaptador = crearAdaptadorHistorialPropio({sesion: acceso.sesion, rpc: acceso.rpc});
      const resultado = await adaptador.cargar();
      if (intento !== actual) return;
      formulario.hidden = true;
      formulario.reset();
      mostrarJornadas(resultado.jornadas);
      aviso.textContent = "Historial propio verificado.";
      vigilancia = setInterval(() => {
        if (!acceso.sesion()) cerrar("La sesión ha caducado.");
      }, 1000);
    } catch (error) {
      if (intento !== actual) return;
      cerrar(error?.codigo === "ZX_ACCESO_RECHAZADO" ?
        "No se pudo iniciar sesión. Revisa el correo y la contraseña." :
        "No se pudo verificar el historial de esta cuenta.");
    }
  });

  salir.addEventListener("click", () => {
    cerrar("Sesión cerrada.");
    correo.focus();
  });
  window.addEventListener("pagehide", () => cerrar(""));
  entrar.disabled = false;
} catch {
  aviso.textContent = "La configuración de Pruebas no está disponible.";
}
