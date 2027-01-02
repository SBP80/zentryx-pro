// ZENTRYX PRO - Transporte HTTP de avisos V1004.
// Utiliza la sesión de Supabase Auth, nunca el PIN o la sesión local como credencial.
// Admite el mismo origen (futuro NAS) o exclusivamente la Edge Function de Zentryx PRO.
(function(){
"use strict";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const esUUID=v=>typeof v==="string"&&UUID.test(v);
const tokenValido=v=>typeof v==="string"&&v.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
const EDGE_ZX="https://idtaamivqbiuxtjywuux.supabase.co";
function crearTransporte({auth,leerSesion,origen,fetcher,validarSesion=()=>true,backend=null}){
 if(typeof auth?.getSession!=="function"||typeof leerSesion!=="function"||typeof fetcher!=="function"||typeof validarSesion!=="function")throw Error("Conexión de avisos sin configurar.");
 const u=new URL(origen);
 if(u.protocol!=="https:"||u.origin!==origen)throw Error("Conexión de avisos no segura.");
 let base=origen+"/api/avisos/dispositivos/",clavePublica=null;
 if(backend!==null){
  if(backend?.url!==EDGE_ZX||typeof backend.publishableKey!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(backend.publishableKey))throw Error("Servidor de avisos no autorizado.");
  base=EDGE_ZX+"/functions/v1/zx-avisos-dispositivos/";
  clavePublica=backend.publishableKey;
 }
 let cuenta=null;
 function local(){
  const s=leerSesion();
  if(!validarSesion()||!esUUID(s?.id)||typeof s.empresa_id!=="string"||!s.empresa_id.trim())throw Error("Necesitas una sesión válida de Zentryx PRO.");
  return {usuario_id:s.id,empresa_id:s.empresa_id};
 }
 const misma=(a,b)=>a.usuario_id===b.usuario_id&&a.empresa_id===b.empresa_id;
 async function credencial(esperada){
  const r=await auth.getSession(),s=r?.data?.session,user=s?.user,m=user?.app_metadata;
  if(r?.error||!tokenValido(s?.access_token)||!esUUID(user?.id)||user.is_anonymous!==false||m?.zentryx_informes_habilitado!==true||m.zentryx_usuario_id!==esperada.usuario_id||m.zentryx_empresa_id!==esperada.empresa_id)throw Error("Necesitas vincular una cuenta segura para activar las notificaciones.");
  if(!misma(local(),esperada))throw Error("La sesión de Zentryx ha cambiado.");
  return {token:s.access_token,propietario:user.id,...esperada};
 }
 async function peticion(ruta,body,configurar=false){
  const esperada=local(),c=await credencial(esperada);
  if(!configurar&&(!cuenta||!misma(cuenta,c)||cuenta.propietario!==c.propietario))throw Error("Vuelve a comprobar el dispositivo.");
  const url=base+ruta;
  const init={method:body===undefined?"GET":"POST",headers:{Accept:"application/json",Authorization:"Bearer "+c.token},credentials:"omit",cache:"no-store",redirect:"error",mode:clavePublica?"cors":"same-origin"};
  if(clavePublica)init.headers.apikey=clavePublica;
  if(body!==undefined){init.headers["Content-Type"]="application/json";init.body=JSON.stringify(body);if(new TextEncoder().encode(init.body).length>4096)throw Error("Solicitud de dispositivo demasiado grande.");}
  // Comprobar de nuevo antes y después de la operación. El servidor valida el JWT.
  if(!misma(local(),esperada))throw Error("La sesión ha cambiado.");
  const respuesta=await fetcher(url,init);
  if(respuesta.redirected===true||(respuesta.url&&respuesta.url!==url))throw Error("Respuesta de avisos no válida.");
  if(!respuesta.ok){
   if(respuesta.status===401||respuesta.status===403)throw Error("Cuenta segura no autorizada para las notificaciones.");
   if(respuesta.status===503)throw Error("El servicio de avisos todavía no está disponible.");
   throw Error("No se ha podido completar la operación de avisos.");
  }
  if(!/^application\/json(?:\s*;|$)/i.test(respuesta.headers.get("content-type")||""))throw Error("Respuesta de avisos no válida.");
  const datos=await respuesta.json();
  const actual=await credencial(esperada);
  if(actual.propietario!==c.propietario)throw Error("La cuenta segura ha cambiado.");
  if(configurar){
   if(datos?.usuario_id!==c.usuario_id||datos?.empresa_id!==c.empresa_id||typeof datos.habilitado!=="boolean"||typeof datos.clave_publica!=="string")throw Error("Configuración de avisos no válida.");
   cuenta=datos.habilitado?{propietario:c.propietario,usuario_id:c.usuario_id,empresa_id:c.empresa_id}:null;
  }else if(datos?.ok!==true||(ruta==="registrar"&&(datos.usuario_id!==c.usuario_id||datos.empresa_id!==c.empresa_id)))throw Error("Operación de avisos no confirmada.");
  return datos;
 }
 return Object.freeze({
  configuracion(){cuenta=null;return peticion("configuracion",undefined,true);},
  registrar({suscripcion}){return peticion("registrar",{suscripcion});},
  revocar({endpoint}){return peticion("revocar",{endpoint});}
 });
}
window.ZX_crearTransporteAvisos=crearTransporte;
// Activación explícita desde la configuración del alojamiento, una vez publicada la API.
// No se cambia el acceso habitual ni se crea una cuenta de manera automática.
if(window.ZX_AVISOS_API_HABILITADA===true&&!window.ZX_AVISOS_DISPOSITIVOS_TRANSPORTE&&window.isSecureContext===true){
 const aislada=window.ZX_SESION_SEGURA_INFORMES;
 const auth=aislada&&Object.freeze({
  async getSession(){
   const previa=await aislada.getSession();
   if(previa?.data?.session)return previa;
   try{
    const s=window.ZENTRYX_readSession(),sb=window.sb;
    if(window.ZENTRYX_BACKEND_CONFIG?.url!==EDGE_ZX||!window.ZENTRYX_sessionValid()||!esUUID(s?.id)||!s.created_at||!s.empresa_id||!sb?.auth?.getSession)return previa;
    const r=await sb.auth.getSession(),user=r?.data?.session?.user,m=user?.app_metadata;
    if(r?.error||!esUUID(user?.id)||user.role!=="authenticated"||user.is_anonymous!==false||
       m?.zentryx_avisos_piloto!==true||m.zentryx_informes_habilitado!==true||
       m.zentryx_usuario_id!==s.id||m.zentryx_empresa_id!==s.empresa_id)return previa;
    const {data:t,error}=await sb.rpc("zx_titular_actual",{});
    const actual=window.ZENTRYX_readSession();
    if(!error&&t?.propietario===true&&t.sujeto===user.id&&t.usuario_id===s.id&&t.empresa_id===s.empresa_id&&
       window.sb===sb&&window.ZENTRYX_sessionValid()&&actual?.id===s.id&&actual.empresa_id===s.empresa_id&&actual.created_at===s.created_at)return r;
   }catch(_){}
   return previa;
  }
 });
 if(auth)window.ZX_AVISOS_SESION_DISPONIBLE=async()=>!!(await auth.getSession())?.data?.session;
 if(auth&&typeof window.ZENTRYX_readSession==="function"&&typeof window.ZENTRYX_sessionValid==="function"){
  window.ZX_AVISOS_DISPOSITIVOS_TRANSPORTE=crearTransporte({auth,leerSesion:window.ZENTRYX_readSession,validarSesion:window.ZENTRYX_sessionValid,origen:location.origin,fetcher:window.fetch.bind(window),backend:window.ZENTRYX_BACKEND_CONFIG});
 }
}
})();
