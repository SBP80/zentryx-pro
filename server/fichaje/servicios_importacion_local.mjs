// V1001 - Composición de revisión e importación local. Exclusivamente Pruebas.
// No publica HTTP, no crea conexiones, no recibe configuración del navegador.
// Las credenciales y la identidad provienen del servidor autenticado.
// Mantener separado el lector de la conexión que realiza la transacción.
import {REF_PRUEBAS} from "./arranque_cloud.mjs";
import {crearProveedorCondicionesImportacion} from "./condiciones_importacion.mjs";
import {crearRevisionImportacionLocal} from "./revisar_importacion_local.mjs";
import {crearImportacionLocal} from "./importar_local.mjs";
export const ZX_VERSION="1001";
export function crearServiciosImportacionLocal({habilitado=false,refProyecto,entorno,piloto,poolLectura,poolImportacion,autenticar,reloj=()=>new Date().toISOString()}={}){
 const denegar=()=>Object.assign(Error("Importación no disponible"),{codigo:"ZX_ACCESO_DENEGADO"});
 if(habilitado!==true){const bloquear=async()=>{throw denegar()};return Object.freeze({revisar:bloquear,importar:bloquear});}
 if(refProyecto!==REF_PRUEBAS||entorno!=="pruebas"||poolLectura===poolImportacion||typeof poolLectura?.query!=="function"||typeof poolImportacion?.connect!=="function"||typeof autenticar!=="function"||typeof reloj!=="function")throw denegar();
 const rolLectura="zx_fichaje_prueba",rolPrivado="zx_fichaje_importacion_prueba";
 const condiciones=crearProveedorCondicionesImportacion({pool:poolLectura,piloto,rolLectura,rolEscritura:rolPrivado});
 return Object.freeze({
  revisar:crearRevisionImportacionLocal({habilitado:true,piloto,pool:poolLectura,autenticar,leerCondiciones:condiciones.leerCondiciones,reloj}),
  importar:crearImportacionLocal({habilitado:true,piloto,rolPrivado,pool:poolImportacion,autenticar,leerHistorico:condiciones.leerHistorico,reloj})
 });
}
