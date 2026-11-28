// V1003 - Referencias de la prueba con validación temporal exacta.
// V1002 - sesión ficticia explícita para el nuevo gestor.
// V1001 - pantalla de prueba de una jornada mixta. Sin Supabase, sin credenciales reales.
import {crearControladorFichajeOffline} from "./src/core/fichaje_offline_controlador.mjs";
import {consultarContinuacionLocal} from "./src/core/fichaje_continuacion_cola.mjs";
const $=id=>document.getElementById(id);
const identidad={usuario_id:"zx-prueba-mixta",empresa_id:"zx-prueba-aislada"},J="9007199254740993";
const sesion={id:identidad.usuario_id,empresa_id:identidad.empresa_id,session_id:"solo-prueba",usuario:"ficticio",nombre:"Prueba"};
window.ZENTRYX={usuarioActual:()=>sesion};window.ZENTRYX_sessionValid=()=>true;window.ZENTRYX_readSession=()=>sesion;window.sb=null;window.supabaseClient=null;
const b=window.ZENTRYX_BACKEND;
const h=t=>"2026-11-28T"+t+"Z",copia=x=>JSON.parse(JSON.stringify(x));
const base={...identidad,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:h("09:10:00"),valido_hasta:h("10:00:00"),jornada:{id:J,usuario_id:identidad.usuario_id,usuario:"ficticio",nombre:"Prueba",fecha:"2026-11-28",entrada:h("07:00:00"),estado:"abierta",segundos_objetivo:25200,config_precio_extra:18,operacion_id:null},fichajes:[{id:"1",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"entrada",created_at:h("07:00:00"),operacion_id:null},{id:"2",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"inicio_descanso",created_at:h("09:00:00"),operacion_id:null}]};
const KEY="zx_prueba_mixta_servidor_v1",N=JSON.stringify;
function leer(){const raw=localStorage.getItem(KEY);return raw===null?{...copia(base),horasExtra:[],agenda:[]}:JSON.parse(raw);}
function guardar(x){localStorage.setItem(KEY,N(x));if(localStorage.getItem(KEY)!==N(x))throw Error("No se pudo guardar la confirmación simulada.");}
function red(){if(!navigator.onLine)throw Error("Recupera la conexión para confirmar.");}
function leerAutorizado(id,u){red();const d=leer();if(id!==J||u!==identidad.usuario_id)throw Error("Prueba incorrecta");return d;}
const transporte={
 async leerContinuacion(id,u){return leerAutorizado(id,u);},
 async leerCierreContinuacion(id,u){return leerAutorizado(id,u);},
 async insertarSiCoincide(p){const d=leerAutorizado(p.jornada_id,p.identidad.usuario_id);if(N(d)!==N(p.esperado)||d.jornada.estado!=="abierta"||p.fichaje.tipo==="entrada"||d.fichajes.some(x=>x.operacion_id===p.fichaje.operacion_id))throw Error("Conflicto de prueba");d.fichajes.push({...p.fichaje,id:String(d.fichajes.length+1)});guardar(d);},
 async aplicarCierreContinuacion(p){const d=leerAutorizado(p.jornada_id,p.identidad.usuario_id);if(N(d)!==N(p.esperado))throw Error("Conflicto de cierre");Object.assign(d.jornada,p.resumen);if(p.horasExtra.accion==="crear")d.horasExtra=[{id:"extra-prueba",...p.horasExtra.datos}];if(p.horasExtra.accion==="actualizar")Object.assign(d.horasExtra[0],p.horasExtra.datos);if(p.horasExtra.accion==="eliminar")d.horasExtra=[];if(p.agenda)d.agenda=[{id:"agenda-prueba",...p.agenda}];guardar(d);}
};
let hora=h("09:15:00"),ocupado=false,preparada=false;
const c=crearControladorFichajeOffline({backend:b,leerSesion:()=>sesion,validarSesion:()=>true,puedeFichar:()=>true,leerContexto:()=>({base}),ahora:()=>hora,generarId:()=>crypto.randomUUID(),hayConexion:()=>navigator.onLine,transporte,zonaHoraria:"Europe/Madrid"});
const etiquetas={entrada:"Entrada",inicio_descanso:"Inicio descanso",fin_descanso:"Fin descanso",inicio_comida:"Inicio comida",fin_comida:"Fin comida",salida:"Salida"};
const horas={fin_descanso:"09:15:00",inicio_comida:"13:00:00",fin_comida:"14:00:00",salida:"16:15:00",inicio_descanso:"12:00:00"};
const estados={dentro:"Trabajando",descanso:"En descanso",comida:"En comida",fuera:"Jornada finalizada",desconocido:"Sin estado verificado"};
function fila(e,txt){const d=document.createElement("div"),a=document.createElement("span"),z=document.createElement("span");a.textContent=etiquetas[e.tipo]||e.tipo;z.textContent=new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit"}).format(new Date(e.created_at))+" · "+txt;d.append(a,z);return d;}
function pintar(){
 try{
  const v=c.consultar(),g=consultarContinuacionLocal(b,identidad),d=leer(),terminado=d.jornada.estado==="cerrada"&&v.pendientes===0;
  $("red").textContent=navigator.onLine?"Con conexión":"Sin conexión";
  $("preparada").textContent=preparada?"Prueba preparada":"Preparando archivos…";
  $("estado").textContent=terminado?"Confirmación de prueba completada":estados[v.estado];
  $("detalle").textContent=terminado?"Una jornada, "+d.fichajes.length+" movimientos. Sin entrada duplicada.":navigator.onLine&&v.pendientes===0?"Activa modo avión y desactiva Wi-Fi para continuar.":v.pendientes?"Los movimientos están guardados en este teléfono.":"Continúa la jornada iniciada con conexión.";
  $("pendientes").textContent=String(v.pendientes);$("remotos").textContent=String(d.fichajes.length);
  const a=$("acciones");a.replaceChildren();
  if(!terminado)for(const tipo of v.acciones){if(!["fin_descanso","inicio_comida","fin_comida","salida","inicio_descanso"].includes(tipo))continue;const btn=document.createElement("button");btn.textContent=etiquetas[tipo];btn.disabled=ocupado||!preparada||navigator.onLine;btn.onclick=()=>{try{hora=h(horas[tipo]);c.registrar({tipo});$("mensaje").textContent="Movimiento guardado en el teléfono.";}catch(e){$("mensaje").textContent=e.message;}finally{pintar();}};a.append(btn);}
  $("enviar").hidden=!(g?.cerrada&&navigator.onLine);$("enviar").disabled=ocupado;
  $("historial").replaceChildren(...d.fichajes.map(e=>fila(e,"confirmado")),...(g?.eventos||[]).filter(e=>!d.fichajes.some(f=>f.operacion_id===e.operacion_id)).map(e=>fila(e,"pendiente")));
 }catch(e){$("estado").textContent="Prueba detenida";$("mensaje").textContent=e.message;}
}
$("enviar").onclick=async()=>{ocupado=true;pintar();try{const r=await c.sincronizar();$("mensaje").textContent=r.ok?"Confirmados "+r.confirmados+" movimientos de prueba.":"Jornada aún abierta.";}catch(e){$("mensaje").textContent=e.message;}finally{ocupado=false;pintar();}};
for(const e of ["online","offline","pageshow"])window.addEventListener(e,pintar);
(async()=>{try{if(navigator.onLine)await navigator.serviceWorker.register("sw-prueba.js");const reg=await navigator.serviceWorker.ready;preparada=!!reg.active&&(await (await caches.open("zx-prueba-continuacion-v3")).keys()).length===18;pintar();}catch(e){$("mensaje").textContent="No se pudo preparar la prueba: "+e.message;}})();
pintar();
