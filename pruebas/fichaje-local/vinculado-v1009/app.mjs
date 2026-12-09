// ZX Fichaje V1009, acceso real de Pruebas. Sin escrituras de fichajes remotas.
import {crearAccesoV1009} from "../src/core/acceso_v1007.mjs?v=1009";
export const ZX_VERSION="1009";
import {acciones,tipos,fechaLocal,finSemana,revisar,resumen} from "../original-v1001/motor.mjs";
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const dur=s=>String(Math.floor(s/3600)).padStart(2,"0")+":"+String(Math.floor(s/60)%60).padStart(2,"0");
const nombres={fuera:"Fuera de jornada",dentro:"Trabajando",descanso:"Descanso",comida:"Comida"};
const mensaje={ZX_JORNADA_COTEJADA:"Jornada enviada y cotejada; copia local conservada.",ZX_RECUPERACION_REVISADA:"Jornada revisada; envío aún desactivado.",ZX_CONDICIONES_NO_VERIFICADAS:"Faltan condiciones laborales verificadas de esa fecha.",ZX_HUELLA_NO_CONFIRMADA:"Falta comprobar la copia de la jornada.",ZX_CONFIRMACION_DESACTIVADA:"El envío histórico sigue desactivado.",ZX_CONFIRMACION_PENDIENTE:"Confirmación pendiente. Se cotejará antes de reenviar.",ZX_RECUPERACION_REQUIERE_REVISION:"La jornada incompleta requiere revisión.",ZX_COINCIDENCIAS:"Ya existen registros de esa fecha. No se sobrescriben.",ZX_SIN_CONEXION:"Sin conexión. Los datos locales se conservan.",ZX_ESCRITURA_DESACTIVADA:"Hay movimientos pendientes. Envío desactivado en esta prueba.",ZX_HISTORIAL_COINCIDE:"El historial consultado coincide.",ZX_SESION_INVALIDA:"Sesión no válida. Identifícate de nuevo.",ZX_SESION_MODIFICADA:"La sesión ha cambiado.",ZX_REGISTRO_NO_ACTIVADO:"Identifícate de nuevo.",ZX_ACCESO_RECHAZADO:"Comprueba tu cuenta de Pruebas.",ZX_CONEXION_NO_DISPONIBLE:"No se puede conectar.",ZX_IDENTIDAD_MODIFICADA:"Identidad modificada. Identifícate de nuevo."};
let servicio=null,datos=null,cotejo=null,revision=0,ocupado=false,diaAnterior="",firma="";
const CLAVE_CUENTA="zx_fichaje_cuenta_v1007";
let reto=null,guardada=null;
try{guardada=JSON.parse(localStorage.getItem(CLAVE_CUENTA)||"null");}catch{}
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const bytes=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
function botones(){
 const permisoLocal=servicio?.permisoLocalDisponible()===true;
 $("vincular").hidden=!permisoLocal||servicio?.modo()!=="online"||!!reto;
 $("confirmar-vinculo").hidden=reto?.tipo!=="vinculo";
 $("abrir-local").hidden=!permisoLocal||!guardada||!!reto;
 $("confirmar-local").hidden=reto?.tipo!=="local";
 for(const id of ["vincular","confirmar-vinculo","abrir-local","confirmar-local"])$(id).disabled=ocupado||((id==="vincular"||id==="confirmar-vinculo")&&!navigator.onLine);
}
const aviso=t=>{$("aviso").textContent=t;};
const texto=e=>mensaje[e?.codigo]||"No se pudo completar la operación. Los registros no se eliminan.";
function elemento(tag,t){const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;}
function limpia(){reto=null;revision++;ocupado=false;datos=null;cotejo=null;firma="";diaAnterior="";servicio?.cerrarLocal();$("clave").value="";$("correo").value="";$("registro").hidden=true;$("acceso").hidden=false;$("panel-registro").hidden=false;$("historial").open=false;$("titulo-historial").textContent="Historial";$("acciones").replaceChildren();$("dias").replaceChildren();$("estado").textContent="";$("pendientes").textContent="";$("festivo").checked=false;$("entrar").disabled=!servicio;botones();for(const id of ["hora","dia","trabajo","descanso","comida","conexion"])$(id).textContent="";}
function dibujaDias(jornadas,pendientes=null){
 const abiertos=new Set([...$("dias").querySelectorAll("details[open]")].map(d=>d.dataset.fecha));
 $("dias").replaceChildren();
 const fechas=[...new Set(jornadas.map(j=>j.fecha))].reverse();
 if(!fechas.length)$("dias").append(elemento("p","Sin movimientos."));
 for(const f of fechas){
  const det=elemento("details");det.className="dia";det.dataset.fecha=f;
  det.open=abiertos.has(f)||(pendientes!==null&&f===fechas[0]);
  det.append(elemento("summary",f));
  for(const j of jornadas.filter(j=>j.fecha===f))for(const e of j.eventos){
   const fila=elemento("div"),movimiento=elemento("span"),etiqueta=elemento("span",tipos[e.tipo]);
   fila.className="mov";movimiento.append(etiqueta);
   if(pendientes!==null){
    const pendiente=pendientes.has(e.id);
    const marca=elemento("small",pendiente?"Pendiente de envío":"Confirmado por el servidor");
    marca.className="estado-mov";fila.dataset.estado=pendiente?"pendiente":"confirmado";
    movimiento.append(marca);
   }
   fila.append(movimiento,elemento("span",fmt.format(new Date(e.fecha))));det.append(fila);
  }
  $("dias").append(det);
 }
}
function conexion(){ $("conexion").textContent=navigator.onLine?"Con conexión":"Sin conexión"; }
function dibuja(){
 if(!datos||!servicio?.cuenta())return;
 const provisional=servicio.modo()==="provisional";
 const ahora=new Date().toISOString(),r=revisar(datos.local),dia=fechaLocal(ahora),f=r.abierta?.j.fecha||dia,t=resumen(datos.local,f,ahora);
 conexion();
 $("hora").textContent=fmt.format(new Date(ahora)).slice(0,5);$("dia").textContent=f;
 $("estado").textContent=nombres[r.estado];for(const k of ["trabajo","descanso","comida"])$(k).textContent=dur(t[k]);
 if(diaAnterior!==dia){$("festivo").checked=false;diaAnterior=dia;}
 $("festivo-label").hidden=r.estado!=="fuera"||finSemana(dia)||datos.local.jornadas.some(j=>j.fecha===dia);
 const locales=datos.vinculaciones.length;
 $("pendientes").textContent=provisional?locales+" movimientos pendientes de envío.":cotejo?.codigo==="ZX_HISTORIAL_COINCIDE"?"Historial cotejado; registros locales conservados.":Number.isInteger(cotejo?.pendientes)?cotejo.pendientes+" movimientos pendientes de envío.":locales+" movimientos guardados en este dispositivo; cotejo pendiente.";
 $("cotejar").hidden=provisional;
 $("cotejar").disabled=ocupado||!navigator.onLine||servicio.modo()!=="online";botones();
 $("nota-registro").textContent=provisional?"Captura provisional en este dispositivo. El envío está desactivado en Pruebas.":"Las horas extra y los importes requieren la configuración laboral del servidor.";
 const pausaSinRed=!provisional&&!navigator.onLine&&!servicio.permisoLocalDisponible();
 const nueva=JSON.stringify([r.estado,ocupado,pausaSinRed,datos.local.jornadas,datos.vinculaciones.length]);
 if(nueva===firma)return;firma=nueva;
 $("acciones").replaceChildren();
 for(const tipo of acciones[r.estado]){const b=elemento("button",tipos[tipo]);b.type="button";b.dataset.tipo=tipo;b.disabled=ocupado||pausaSinRed;b.addEventListener("click",()=>marcar(tipo));$("acciones").append(b);}
 dibujaDias(datos.local.jornadas,provisional?new Set(datos.vinculaciones.map(v=>v.operacion_id)):null);
}
async function refrescar(g){const d=await servicio.leerLocal();if(g!==revision||!servicio.cuenta())return false;datos=d;dibuja();return true;}
async function ejecutar(fn){if(ocupado||!servicio?.cuenta())return;const g=revision;ocupado=true;dibuja();try{await fn(g);}catch(e){if(g===revision){if(!servicio.cuenta()){limpia();aviso(texto(e));}else aviso(texto(e));}}finally{if(g===revision){ocupado=false;dibuja();}}}
async function marcar(tipo){await ejecutar(async g=>{const r=await servicio.marcar(tipo,tipo==="entrada"?{festivo:$("festivo").checked}:{});if(g!==revision)return;cotejo=null;if(await refrescar(g))aviso(tipos[r.tipo]+" guardado localmente. No enviado al servidor.");});}
async function comprobar(){await ejecutar(async g=>{const r=await servicio.cotejar();if(g!==revision)return;cotejo=r;if(await refrescar(g))aviso(mensaje[r.codigo]||"Se requiere revisión. No se eliminan registros.");});}
$("login").addEventListener("submit",async e=>{
 e.preventDefault();if(!servicio||ocupado)return;
 const g=++revision;ocupado=true;$("entrar").disabled=true;
 const c=$("correo").value,k=$("clave").value;$("clave").value="";
 try{
  await servicio.entrar(c,k);if(g!==revision)return;
  if(!await refrescar(g))return;
  const provisional=servicio.modo()==="provisional";
  if(provisional){$("titulo-historial").textContent="Historial propio";$("historial").open=true;}
  $("acceso").hidden=true;$("registro").hidden=false;
  aviso(provisional?"Captura provisional disponible.":"Sesión de Pruebas verificada.");
 }catch(e){if(g===revision){limpia();aviso(texto(e));}}
 finally{if(g===revision){ocupado=false;$("entrar").disabled=false;dibuja();botones();}}
});
$("salir").addEventListener("click",()=>{limpia();aviso("Sesión cerrada. Los registros locales se conservan.");});
$("cotejar").addEventListener("click",comprobar);
window.addEventListener("online",()=>{dibuja();if(servicio?.modo()==="online")void comprobar();});
window.addEventListener("offline",dibuja);
window.addEventListener("pagehide",()=>{if(servicio?.modo()==="provisional"||(ocupado&&!servicio?.cuenta())){limpia();aviso("");}});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&servicio?.cuenta()&&!ocupado)void ejecutar(async g=>{cotejo=null;await refrescar(g);});});
async function accionAcceso(fn){if(ocupado||!servicio)return;const g=revision;ocupado=true;botones();try{await fn(g);}catch(e){if(g===revision){reto=null;aviso(texto(e));}}finally{if(g===revision){ocupado=false;botones();dibuja();}}}
$("vincular").addEventListener("click",()=>accionAcceso(async g=>{
 const cuenta=servicio.cuenta();if(!cuenta||!navigator.onLine)throw Error("ZX_SESION_INVALIDA");
 const challenge=crypto.getRandomValues(new Uint8Array(32)),uid=new TextEncoder().encode(cuenta.propietario);
 const c=await navigator.credentials.create({publicKey:{challenge,rp:{name:"ZX Fichaje Pruebas",id:location.hostname},user:{id:uid,name:cuenta.propietario,displayName:"ZX Fichaje"},pubKeyCredParams:[{type:"public-key",alg:-7}],authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"required",userVerification:"required"},attestation:"none",timeout:60000}});
 const r=c?.response,j=JSON.parse(new TextDecoder().decode(r.clientDataJSON));
 const ad=new Uint8Array(r.getAuthenticatorData()),rp=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(location.hostname)));
 if(g!==revision||c.type!=="public-key"||j.type!=="webauthn.create"||j.origin!==location.origin||j.challenge!==b64(challenge)||j.crossOrigin===true||r.getPublicKeyAlgorithm()!==-7||ad.length<37||(ad[32]&5)!==5||!rp.every((v,i)=>ad[i]===v)||!r.getPublicKey())throw Error("ZX_CREDENCIAL_INVALIDA");
 const p=await servicio.prepararVinculo({credencialId:c.rawId,clavePublicaSPKI:r.getPublicKey()});
 if(g!==revision)return;reto={tipo:"vinculo",p};aviso("Confirma el vínculo antes de 60 segundos.");
}));
$("confirmar-vinculo").addEventListener("click",()=>accionAcceso(async g=>{
 if(reto?.tipo!=="vinculo")return;const p=reto.p;reto=null;
 const c=await navigator.credentials.get({publicKey:p});const r=await servicio.confirmarVinculo(c);
 if(g!==revision)return;localStorage.setItem(CLAVE_CUENTA,JSON.stringify(r.cuenta));guardada=r.cuenta;aviso("Permiso local guardado. Válido hasta "+new Date(r.venceMs).toLocaleString("es-ES")+".");
}));
$("abrir-local").addEventListener("click",()=>accionAcceso(async g=>{
 if(!guardada)return;const p=await servicio.prepararLocal(guardada);if(g!==revision)return;reto={tipo:"local",p};aviso("Pulsa Identificarme antes de 60 segundos.");
}));
$("confirmar-local").addEventListener("click",()=>accionAcceso(async g=>{
 if(reto?.tipo!=="local")return;const p=reto.p;reto=null;
 const c=await navigator.credentials.get({publicKey:p});await servicio.confirmarLocal(c);if(g!==revision)return;
 if(await refrescar(g)){$("acceso").hidden=true;$("registro").hidden=false;aviso("Identidad verificada. Puedes fichar sin conexión.");}
}));
try{const c=window.ZX_FICHAJE_PRUEBAS_CONFIG;servicio=crearAccesoV1009({indexedDB,clavePublica:c.clavePublica,origen:location.origin,emisorId:c.emisorId,claveEmisorSPKI:bytes(c.claveEmisorSPKI),online:()=>navigator.onLine,habilitarRecuperacion:c.habilitarRecuperacion===true});botones();}catch{aviso("Acceso de Pruebas no configurado.");$("entrar").disabled=true;}
setInterval(()=>{if(!$("registro").hidden&&!servicio?.cuenta()){limpia();aviso("Sesión caducada. Los registros locales se conservan.");}else dibuja();},1000);
