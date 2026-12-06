// Zentryx PRO V1001: informe mínimo de dispositivo, exclusivamente de lectura.
// Usado por el informe compartible del panel Dev. No transmite ni guarda datos.
export const ZX_VERSION="1001";
const leer=(f,def=null)=>{try{return f()??def;}catch{return def;}};
const version=v=>typeof v==="string"&&/^\d{1,8}$/.test(v)?v:null;
const numero=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const booleano=v=>typeof v==="boolean"?v:null;
// Clasificar sin devolver URL, ID del proyecto, parámetros ni credenciales.
function entorno(v){
 if(typeof v!=="string")return "desconocido";
 if(v==="https://idtaamivqbiuxtjywuux.supabase.co"||v==="https://idtaamivqbiuxtjywuux.supabase.co/")return "produccion";
 if(v==="https://vgjojudvojnhmnmmlhnz.supabase.co"||v==="https://vgjojudvojnhmnmmlhnz.supabase.co/")return "pruebas";
 return "desconocido";
}
export function diagnosticoDispositivo(w){
 const titulo=leer(()=>w.document.title,"");
 const etiqueta=typeof titulo==="string"&&titulo.length<=200?/^Zentryx PRO V(\d{1,8})(?: · (Pruebas|Producción|Piloto))?$/i.exec(titulo):null;
 const declarado=etiqueta?.[2]?.toLowerCase()==="pruebas"?"pruebas":etiqueta?.[2]?.toLowerCase()==="producción"?"produccion":etiqueta?.[2]?.toLowerCase()==="piloto"?"piloto":"desconocido";
 const config=entorno(leer(()=>w.ZENTRYX_BACKEND_CONFIG.url));
 const activo=entorno(leer(()=>w.sb.supabaseUrl));
 const app=version(leer(()=>w.ZX_VERSION));
 const tituloVersion=version(etiqueta?.[1]);
 const st=leer(()=>w.ZENTRYX_BACKEND.status(),{});
 const pendientes=numero(leer(()=>st.pending));
 const online=booleano(leer(()=>w.navigator.onLine));
 const standalone=booleano(leer(()=>w.navigator.standalone));
 const modo=standalone===true||leer(()=>w.matchMedia("(display-mode: standalone)").matches)===true?"instalada":standalone===false||leer(()=>w.matchMedia("(display-mode: browser)").matches)===true?"navegador":"desconocido";
 const entornoEstado=config==="desconocido"||activo==="desconocido"||!["pruebas","produccion"].includes(declarado)?"sin_confirmar":config===activo&&activo===declarado?"coincide":"discrepancia";
 return {
  esquema:1,
  version_diagnostico:ZX_VERSION,
  version_app:app,
  version_titulo:tituloVersion,
  version_coincide:app&&tituloVersion?app===tituloVersion:null,
  entorno_declarado:declarado,
  entorno_configurado:config,
  entorno_cliente:activo,
  entorno_estado:entornoEstado,
  modo,
  conexion_dispositivo:online,
  conexion_backend: booleano(leer(()=>st.online)),
  version_backend:version(leer(()=>st.version)),
  pendientes,
  estado_cola:pendientes===null?"desconocido":pendientes===0?"sin_pendientes":"pendientes",
  servicio_worker:leer(()=>!!w.navigator.serviceWorker.controller)===true?"controla_pagina":leer(()=>!!w.navigator.serviceWorker)===true?"sin_control":"desconocido"
 };
}
