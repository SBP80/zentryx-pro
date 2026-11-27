// ZENTRYX PRO - Sesión segura de informes y avisos V1001.
// Cliente de Auth separado del cliente habitual de datos. No modifica window.sb.
// No persiste tokens: primera fase, exclusiva de pruebas, sin alterar el login actual.
(function(){
"use strict";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function crearSesionSegura({crearCliente,url,clavePublica,leerSesion,validarSesion}){
 if(typeof crearCliente!=="function"||typeof leerSesion!=="function"||typeof validarSesion!=="function")throw Error("Sesión segura sin configurar.");
 const u=new URL(url);
 if(u.protocol!=="https:"||u.origin!==url||typeof clavePublica!=="string"||!clavePublica)throw Error("Servidor no válido.");
 let cliente=null,marca=null,revision=0;
 function local(){
  const s=leerSesion();
  if(!validarSesion()||!uuid.test(String(s?.id||""))||typeof s?.empresa_id!=="string"||!s.empresa_id.trim())return null;
  return JSON.stringify([String(s.id),s.empresa_id,String(s.created_at||"")]);
 }
 function descartar(){
  const anterior=cliente;cliente=null;marca=null;revision++;
  if(anterior){
   try{anterior.auth.stopAutoRefresh?.();}catch(_){}
   try{anterior.auth.dispose?.();}catch(_){}
  }
 }
 function actual(){
  const m=local();
  if(!m){descartar();throw Error("Necesitas una sesión válida de Zentryx PRO.");}
  if(cliente&&marca!==m)descartar();
  if(!cliente){
   cliente=crearCliente(url,clavePublica,{auth:{storageKey:"zx-informes-auth-v1",persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:"pkce"}});
   marca=m;
  }
  return {auth:cliente.auth,marca:m,revision};
 }
 function vigente(c){return c.revision===revision&&c.marca===local()&&c.marca===marca;}
 function coincide(user,m){
  const [id,empresa]=JSON.parse(m),meta=user?.app_metadata;
  return !!user&&uuid.test(String(user.id||""))&&user.is_anonymous===false&&user.role==="authenticated"&&meta?.zentryx_informes_habilitado===true&&meta.zentryx_usuario_id===id&&meta.zentryx_empresa_id===empresa;
 }
 return Object.freeze({
  async getSession(){
   try{
    const c=actual(),r=await c.auth.getSession();
    if(!vigente(c)||r?.error||!coincide(r?.data?.session?.user,c.marca))return {data:{session:null},error:null};
    return r;
   }catch(_){return {data:{session:null},error:null};}
  },
  // Para cuentas creadas y asignadas previamente por un administrador de confianza.
  // Nunca se autoriza por el correo guardado en la ficha del trabajador.
  async solicitarCodigo(correo){
   if(typeof correo!=="string"||correo.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(correo))throw Error("Correo no válido.");
   const c=actual(),r=await c.auth.signInWithOtp({email:correo,options:{shouldCreateUser:false}});
   if(!vigente(c))throw Error("La sesión de Zentryx ha cambiado.");
   if(r?.error)throw Error("No se pudo solicitar el código. Comprueba que tu cuenta esté autorizada.");
   return {ok:true};
  },
  async verificarCodigo(correo,codigo){
   if(typeof correo!=="string"||correo.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(correo)||typeof codigo!=="string"||!/^\d{6,10}$/.test(codigo))throw Error("Correo o código no válido.");
   const c=actual(),r=await c.auth.verifyOtp({email:correo,token:codigo,type:"email"});
   if(!vigente(c)||r?.error||!r?.data?.session||!coincide(r.data.session.user,c.marca)){
    // No conservar la sesión de una cuenta que corresponda a otro trabajador.
    try{await c.auth.signOut({scope:"local"});}catch(_){}
    if(vigente(c))descartar();
    throw Error("No se ha podido verificar una cuenta autorizada para este trabajador.");
   }
   return {ok:true};
  },
  async cerrar(){
   const anterior=cliente;descartar();
   if(anterior)try{await anterior.auth.signOut({scope:"local"});}catch(_){}
  }
 });
}
window.ZX_crearSesionSeguraInformes=crearSesionSegura;
if(window.ZX_AVISOS_API_HABILITADA===true&&window.isSecureContext===true){
 const cfg=window.ZENTRYX_BACKEND_CONFIG;
 if(cfg&&typeof window.supabase?.createClient==="function"&&typeof window.ZENTRYX_readSession==="function"&&typeof window.ZENTRYX_sessionValid==="function"){
  window.ZX_SESION_SEGURA_INFORMES=crearSesionSegura({crearCliente:window.supabase.createClient.bind(window.supabase),url:cfg.url,clavePublica:cfg.publishableKey,leerSesion:window.ZENTRYX_readSession,validarSesion:window.ZENTRYX_sessionValid});
 }
}
})();
