// ZX Fichaje V1001, pantalla candidata. Sin escrituras remotas.
import {crearFichajeAutenticadoPruebas} from "../src/core/acceso_historial_pruebas_v1001.mjs?v=1001";
import {acciones,tipos,fechaLocal,finSemana,revisar,resumen} from "../original-v1001/motor.mjs";
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const dur=s=>String(Math.floor(s/3600)).padStart(2,"0")+":"+String(Math.floor(s/60)%60).padStart(2,"0");
const nombres={fuera:"Fuera de jornada",dentro:"Trabajando",descanso:"Descanso",comida:"Comida"};
const mensaje={ZX_SIN_CONEXION:"Sin conexión. Los datos locales se conservan.",ZX_ESCRITURA_DESACTIVADA:"Hay movimientos pendientes. Envío desactivado en esta prueba.",ZX_HISTORIAL_COINCIDE:"El historial consultado coincide.",ZX_SESION_INVALIDA:"Sesión no válida. Identifícate de nuevo.",ZX_SESION_MODIFICADA:"La sesión ha cambiado.",ZX_REGISTRO_NO_ACTIVADO:"Identifícate de nuevo.",ZX_ACCESO_RECHAZADO:"Comprueba tu cuenta de Pruebas.",ZX_CONEXION_NO_DISPONIBLE:"No se puede conectar.",ZX_IDENTIDAD_MODIFICADA:"Identidad modificada. Identifícate de nuevo."};
let servicio=null,datos=null,cotejo=null,revision=0,ocupado=false,diaAnterior="",firma="";
const aviso=t=>{$("aviso").textContent=t;};
const texto=e=>mensaje[e?.codigo]||"No se pudo completar la operación. Los registros no se eliminan.";
function elemento(tag,t){const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;}
function limpia(){revision++;ocupado=false;datos=null;cotejo=null;firma="";diaAnterior="";servicio?.cerrarLocal();$("clave").value="";$("correo").value="";$("registro").hidden=true;$("acceso").hidden=false;$("acciones").replaceChildren();$("dias").replaceChildren();$("estado").textContent="";$("pendientes").textContent="";$("festivo").checked=false;$("entrar").disabled=!servicio;for(const id of ["hora","dia","trabajo","descanso","comida","conexion"])$(id).textContent="";}
function dibuja(){
 if(!datos||!servicio?.cuenta())return;
 const ahora=new Date().toISOString(),r=revisar(datos.local),dia=fechaLocal(ahora),f=r.abierta?.j.fecha||dia,t=resumen(datos.local,f,ahora);
 $("conexion").textContent=navigator.onLine?"Con conexión":"Sin conexión";
 $("hora").textContent=fmt.format(new Date(ahora)).slice(0,5);$("dia").textContent=f;
 $("estado").textContent=nombres[r.estado];for(const k of ["trabajo","descanso","comida"])$(k).textContent=dur(t[k]);
 if(diaAnterior!==dia){$("festivo").checked=false;diaAnterior=dia;}
 $("festivo-label").hidden=r.estado!=="fuera"||finSemana(dia)||datos.local.jornadas.some(j=>j.fecha===dia);
 const locales=datos.vinculaciones.length;
 $("pendientes").textContent=cotejo?.codigo==="ZX_HISTORIAL_COINCIDE"?"Historial cotejado; registros locales conservados.":cotejo?.codigo==="ZX_ESCRITURA_DESACTIVADA"?cotejo.pendientes+" movimientos pendientes de envío.":locales+" movimientos guardados en este dispositivo; cotejo pendiente.";
 $("cotejar").disabled=ocupado||!navigator.onLine;
 const nueva=JSON.stringify([r.estado,ocupado,datos.local.jornadas,datos.vinculaciones.length]);
 if(nueva===firma)return;firma=nueva;
 $("acciones").replaceChildren();
 for(const tipo of acciones[r.estado]){const b=elemento("button",tipos[tipo]);b.type="button";b.dataset.tipo=tipo;b.disabled=ocupado;b.addEventListener("click",()=>marcar(tipo));$("acciones").append(b);}
 $("dias").replaceChildren();
 const fechas=[...new Set(datos.local.jornadas.map(j=>j.fecha))].reverse();
 if(!fechas.length)$("dias").append(elemento("p","Sin movimientos."));
 for(const f of fechas){const det=elemento("details"),cab=elemento("summary",f);det.className="dia";det.append(cab);for(const j of datos.local.jornadas.filter(j=>j.fecha===f))for(const e of j.eventos){const fila=elemento("div");fila.className="mov";fila.append(elemento("span",tipos[e.tipo]),elemento("span",fmt.format(new Date(e.fecha))));det.append(fila);}$("dias").append(det);}
}
async function refrescar(g){const d=await servicio.leerLocal();if(g!==revision||!servicio.cuenta())return false;datos=d;dibuja();return true;}
async function ejecutar(fn){if(ocupado||!servicio?.cuenta())return;const g=revision;ocupado=true;dibuja();try{await fn(g);}catch(e){if(g===revision){if(!servicio.cuenta()){limpia();aviso(texto(e));}else aviso(texto(e));}}finally{if(g===revision){ocupado=false;dibuja();}}}
async function marcar(tipo){await ejecutar(async g=>{const r=await servicio.marcar(tipo,tipo==="entrada"?{festivo:$("festivo").checked}:{});if(g!==revision)return;cotejo=null;if(await refrescar(g))aviso(tipos[r.tipo]+" guardado localmente. No enviado al servidor.");});}
async function comprobar(){await ejecutar(async g=>{const r=await servicio.cotejar();if(g!==revision)return;cotejo=r;if(await refrescar(g))aviso(mensaje[r.codigo]||"Se requiere revisión. No se eliminan registros.");});}
$("login").addEventListener("submit",async e=>{e.preventDefault();if(!servicio||ocupado)return;const g=++revision;ocupado=true;$("entrar").disabled=true;const c=$("correo").value,k=$("clave").value;$("clave").value="";try{await servicio.entrar(c,k);if(g!==revision)return;if(await refrescar(g)){$("acceso").hidden=true;$("registro").hidden=false;aviso("Sesión de Pruebas verificada.");}}catch(e){if(g===revision){limpia();aviso(texto(e));}}finally{if(g===revision){ocupado=false;$("entrar").disabled=false;dibuja();}}});
$("salir").addEventListener("click",()=>{limpia();aviso("Sesión cerrada. Los registros locales se conservan.");});
$("cotejar").addEventListener("click",comprobar);
window.addEventListener("online",()=>{dibuja();void comprobar();});window.addEventListener("offline",dibuja);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&servicio?.cuenta()&&!ocupado)void ejecutar(async g=>{cotejo=null;await refrescar(g);});});
try{servicio=crearFichajeAutenticadoPruebas({indexedDB,clavePublica:window.ZX_FICHAJE_PRUEBAS_CONFIG?.clavePublica,online:()=>navigator.onLine});}catch{aviso("Acceso de Pruebas no configurado.");$("entrar").disabled=true;}
setInterval(()=>{if(!$("registro").hidden&&!servicio?.cuenta()){limpia();aviso("Sesión caducada. Los registros locales se conservan.");}else dibuja();},1000);
