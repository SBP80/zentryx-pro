// Zentryx PRO - Avisos de navegación V1. No ficha, no guarda formularios y no navega al recibir un mensaje.
(function(){
"use strict";
window.ZX_instalarNavegacionAvisos=function({puede,moduloActual,abrir,registrarLimpieza}){
 const sw=navigator.serviceWorker;
 if(!sw||typeof sw.addEventListener!=="function")return;
 const origen=new URL("./sw-avisos.js",location.href).href;
 const id="zx_aviso_ir_fichaje";
 function quitar(){document.getElementById(id)?.remove();}
 function autorizado(){try{return window.ZENTRYX_sessionValid()===true&&puede("fichaje")===true;}catch(_){return false;}}
 function modalAbierto(){
  if(document.body.classList.contains("zx_modal_abierto"))return true;
  return Array.from(document.querySelectorAll('[aria-modal="true"],.zx_modal_fondo,#zx_pr_modal,#zx_modal_trabajo,#zx_modal_cliente,#zx_modal_fichaje,#zx_modal_agenda,#zx_modal_vehiculo,#zx_al_modal,#zx_modal')).some(el=>!el.hidden&&el.getClientRects().length>0);
 }
 function recibir(e){
  if(e.source?.scriptURL!==origen||e.data?.tipo!=="zx-aviso-fichaje"||!autorizado()||moduloActual()==="fichaje")return;
  if(document.getElementById(id))return;
  const cabecera=document.getElementById("zx_topbar_actions");
  if(!cabecera)return;
  const btn=document.createElement("button");
  btn.id=id;btn.type="button";btn.textContent="Fichar";btn.setAttribute("aria-label","Recordatorio: abrir Fichaje");
  btn.style.cssText="flex:0 0 auto;min-height:36px;padding:4px 8px;border:1px solid #2563eb;border-radius:8px;color:white;background:#2563eb;font:700 12px system-ui;cursor:pointer";
  btn.onclick=function(){
   if(!autorizado()){quitar();return;}
   if(moduloActual()==="fichaje"){quitar();return;}
   if(moduloActual()!=="inicio"||modalAbierto()){window.alert("Vuelve a Inicio después de guardar tus cambios para abrir Fichaje desde el aviso.");return;}
   // No existe un indicador global de edición pendiente en todos los módulos.
   if(!window.confirm("Guarda los cambios pendientes antes de cambiar de módulo. ¿Abrir Fichaje ahora?"))return;
   if(!autorizado()||moduloActual()!=="inicio"||modalAbierto())return;
   if(abrir("fichaje")===true)quitar();
  };
  cabecera.prepend(btn);
 }
 function alNavegar(){if(!autorizado()||moduloActual()==="fichaje")quitar();}
 sw.addEventListener("message",recibir);
 document.addEventListener("zentryx:navigation",alNavegar);
 registrarLimpieza(function(){sw.removeEventListener("message",recibir);document.removeEventListener("zentryx:navigation",alNavegar);quitar();});
};
})();
