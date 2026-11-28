// ===============================
// ZENTRYX PRO - SESSION
// V3159 - Una página abierta conserva su identidad; no adopta otra sesión ni la elimina.
// V3158 - No renovar sesiones incompletas ni ampliar la caducidad; comprobar identidad antes de reanudar.
// V3157 - REANUDACIÓN SEGURA EN IPHONE/PWA: EL TIEMPO EN SEGUNDO PLANO NO CUENTA COMO INACTIVIDAD; CAPTURA DE ACTIVIDAD EN FASE CAPTURE; DIAGNÓSTICO DE CIERRES AUTOMÁTICOS
// V3156 - CIERRE DE SESIÓN PERSISTENTE HASTA NUEVO LOGIN
// ===============================
(function(){
"use strict";

const ZX_VERSION="3159";
const ZX_APP_VERSION=String(window.ZX_VERSION || window.ZX_APP_VERSION || "3634");

const SESSION_KEY="zentryx_session";
const USER_KEY="usuario";
const DEVICE_KEY="zentryx_device_id";
const SESSION_EVENT_KEY="zentryx_session_event";
const LOGOUT_GUARD_KEY="zentryx_logout_guard";
const SESSION_DIAGNOSTIC_KEY="zentryx_session_diagnostic";

const LOGIN_URL="index.html?v="+ZX_APP_VERSION+"&t="+Date.now();
const APP_URL="app.html?v="+ZX_APP_VERSION+"&t="+Date.now();

// Duración máxima absoluta de una sesión.
const MAX_SESSION_MS=12*60*60*1000;
// Cierre por inactividad.
const INACTIVITY_MS=90*60*1000;
// Evita escribir en localStorage con cada toque o desplazamiento.
const ACTIVITY_WRITE_INTERVAL_MS=30*1000;
// Revisión periódica cuando la aplicación permanece abierta.
const VALIDATION_INTERVAL_MS=30*1000;

let lastActivityWrite=0;
let redirecting=false;
let activityControlStarted=false;
let identidadPagina=null;
let paginaReemplazada=false;

function now(){
  return Date.now();
}

function parseTime(value){
  if(value===null || value===undefined || value==="") return null;

  if(typeof value==="number" && Number.isFinite(value)){
    return value;
  }

  if(typeof value==="string"){
    const numeric=Number(value);
    if(Number.isFinite(numeric) && numeric>0) return numeric;

    const parsed=Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }

  return null;
}

function readRaw(key){
  try{
    const raw=localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }catch(error){
    return null;
  }
}

function saveRaw(key,value){
  try{
    localStorage.setItem(key,JSON.stringify(value));
    return true;
  }catch(error){
    return false;
  }
}

function removeRaw(key){
  try{
    localStorage.removeItem(key);
  }catch(error){}
}

function sanitizeLocalUser(usuario){
  if(!usuario || typeof usuario!=="object") return {};

  const out={
    id:usuario.id===null || usuario.id===undefined ? "" : String(usuario.id),
    usuario:String(usuario.usuario || "").trim(),
    nombre:String(usuario.nombre || usuario.usuario || "").trim(),
    rol:String(usuario.rol || "Usuario").trim(),
    empresa_id:usuario.empresa_id || "demo",
    permisos:usuario.permisos && typeof usuario.permisos==="object" ? usuario.permisos : {}
  };

  if(usuario.foto_url) out.foto_url=String(usuario.foto_url);
  if(usuario.estado!==undefined && usuario.estado!==null) out.estado=String(usuario.estado);
  if(usuario.activo!==undefined) out.activo=usuario.activo!==false;
  if(usuario.tecnico===true) out.tecnico=true;
  if(usuario.desarrollador===true) out.desarrollador=true;

  return out;
}

function sanitizeStoredUser(){
  const actual=readRaw(USER_KEY);
  if(!actual || typeof actual!=="object") return;
  saveRaw(USER_KEY,sanitizeLocalUser(actual));
}

function safePathname(){
  try{
    return String(location.pathname || "").toLowerCase();
  }catch(error){
    return "";
  }
}

function isLoginPage(){
  const path=safePathname();
  return path.endsWith("/") || path.endsWith("index.html") || path.includes("/index.html");
}

function isAppPage(){
  return safePathname().includes("app.html");
}

function createRandomId(prefix){
  try{
    if(window.crypto && typeof window.crypto.randomUUID==="function"){
      return prefix+window.crypto.randomUUID();
    }
  }catch(error){}

  return prefix+Date.now()+"_"+Math.random().toString(16).slice(2)+Math.random().toString(16).slice(2);
}

function getDeviceId(){
  try{
    let id=localStorage.getItem(DEVICE_KEY);

    if(!id){
      id=createRandomId("dev_");
      localStorage.setItem(DEVICE_KEY,id);
    }

    return id;
  }catch(error){
    return "dev_temp";
  }
}

function normalizeSession(session){
  if(!session || typeof session!=="object") return null;
  if(session.id===null || session.id===undefined || !String(session.id).trim()) return null;
  if(!session.usuario || !String(session.usuario).trim()) return null;

  const current=now();
  const created=parseTime(session.created_at) ?? parseTime(session.inicio);
  const last=parseTime(session.last_activity) ?? parseTime(session.actividad) ?? created;
  if(!Number.isFinite(created)||created<=0||created>current||
     !Number.isFinite(last)||last<created||last>current||
     typeof session.session_id!=="string"||!session.session_id.trim()) return null;
  const absoluteExpiry=created+MAX_SESSION_MS;
  const suppliedExpiry=parseTime(session.expires_at);
  if(session.expires_at!=null && (!Number.isFinite(suppliedExpiry)||suppliedExpiry<=created)) return null;
  const expires=suppliedExpiry===null ? absoluteExpiry : Math.min(suppliedExpiry,absoluteExpiry);
  const background=parseTime(session.background_since);
  if(session.background_since!=null && (!Number.isFinite(background)||background<created||background>current)) return null;

  return {
    id:String(session.id),
    usuario:String(session.usuario).trim(),
    nombre:String(session.nombre || session.usuario).trim(),
    rol:String(session.rol || "Usuario").trim(),
    empresa_id:session.empresa_id || "demo",
    permisos:session.permisos && typeof session.permisos==="object" ? session.permisos : {},
    created_at:created,
    last_activity:last,
    expires_at:expires,
    inicio:session.inicio || new Date(created).toISOString(),
    actividad:new Date(last).toISOString(),
    background_since:background,
    session_id:session.session_id,
    dispositivo_id:session.dispositivo_id || getDeviceId()
  };
}

function readSession(){
  return normalizeSession(readRaw(SESSION_KEY));
}

// Se fija al cargar app.html, no al recibir una sesión de otra pestaña.
function firmaPagina(s){
  return s?JSON.stringify([String(s.id),String(s.empresa_id),String(s.session_id)]):null;
}
function paginaSustituida(s=readSession()){
  if(!identidadPagina)return false;
  if(firmaPagina(s)!==identidadPagina)paginaReemplazada=true;
  return paginaReemplazada;
}
function salirPaginaSustituida(){
  redirect(readSession()?APP_URL:LOGIN_URL);
}
function leerSesionPagina(){
  const s=readSession();
  return paginaSustituida(s)?null:s;
}

function saveSession(session){
  if(paginaSustituida())return false;
  const normalized=normalizeSession(session);
  if(identidadPagina&&firmaPagina(normalized)!==identidadPagina)return false;
  return normalized ? saveRaw(SESSION_KEY,normalized) : false;
}

function broadcastSessionEvent(type){
  try{
    localStorage.setItem(SESSION_EVENT_KEY,JSON.stringify({
      type:type,
      at:now(),
      id:createRandomId("evt_")
    }));
  }catch(error){}
}

function clearSession(options){
  // Una pestaña anterior no tiene derecho a cerrar la sesión que la sustituyó.
  if(paginaSustituida())return false;
  const opts=options || {};
  removeRaw(SESSION_KEY);
  removeRaw(USER_KEY);
  if(window.ZENTRYX_SECURITY && typeof window.ZENTRYX_SECURITY.clearSessionPin==="function"){
    window.ZENTRYX_SECURITY.clearSessionPin();
  }
  lastActivityWrite=0;

  if(opts.broadcast!==false){
    broadcastSessionEvent("logout");
  }
}

function saveSessionDiagnostic(reason,extra){
  try{
    localStorage.setItem(SESSION_DIAGNOSTIC_KEY,JSON.stringify(Object.assign({
      reason:String(reason || "unknown"),
      at:now(),
      page:safePathname(),
      hidden:!!document.hidden
    },extra || {})));
  }catch(error){}
}

function absoluteSessionValid(session,current){
  if(!session) return false;
  const t=current==null ? now() : current;
  return t<session.expires_at && t<session.created_at+MAX_SESSION_MS;
}

function markBackgroundStart(){
  if(!isAppPage()) return false;
  const status=sessionStatus();
  if(!status.valid) return false;
  const session=status.session;
  const current=now();

  // El instante de ocultación cuenta como actividad real. A partir de aquí
  // el tiempo suspendido por iOS no debe consumirse como "inactividad".
  session.last_activity=current;
  session.actividad=new Date(current).toISOString();
  session.background_since=current;
  // Conservar expires_at, incluido un límite anterior al máximo absoluto.
  const saved=saveSession(session);
  if(saved) lastActivityWrite=current;
  return saved;
}

function resumeFromBackground(){
  const status=sessionStatus();
  if(!status.valid) return false;
  const session=status.session;
  const current=now();

  const hiddenSince=parseTime(session.background_since);
  if(hiddenSince){
    session.last_activity=current;
    session.actividad=new Date(current).toISOString();
    session.background_since=null;
    // Conservar expires_at, incluido un límite anterior al máximo absoluto.
    const saved=saveSession(session);
    if(saved) lastActivityWrite=current;
    return saved;
  }

  return true;
}

function sessionStatus(){
  const session=readSession();

  if(paginaSustituida(session))return {valid:false,reason:"session_replaced",session:null};
  if(!session){
    return {valid:false,reason:"missing",session:null};
  }

  const current=now();

  if(current>=session.expires_at || current>=session.created_at+MAX_SESSION_MS){
    return {valid:false,reason:"expired",session:session};
  }

  const storedUser=readRaw(USER_KEY);
  if(storedUser && ((storedUser.id!==undefined && String(storedUser.id)!==String(session.id)) ||
    (storedUser.empresa_id!==undefined && String(storedUser.empresa_id)!==String(session.empresa_id)))){
    return {valid:false,reason:"user_mismatch",session:session};
  }

  // Mientras exista una marca válida de segundo plano no se aplica el reloj
  // de inactividad. Esto protege también frente a temporizadores aplazados por
  // iOS que puedan ejecutarse justo antes del evento de reanudación.
  if(parseTime(session.background_since)){
    return {valid:true,reason:"background",session:session};
  }

  if(current-session.last_activity>=INACTIVITY_MS){
    return {valid:false,reason:"inactive",session:session};
  }

  return {valid:true,reason:"ok",session:session};
}

function sessionValid(){
  return sessionStatus().valid;
}

function updateActivity(force){
  const status=sessionStatus();
  if(!status.valid) return false;

  const current=now();
  if(!force && current-lastActivityWrite<ACTIVITY_WRITE_INTERVAL_MS){
    return true;
  }

  const session=status.session;
  session.last_activity=current;
  session.actividad=new Date(current).toISOString();
  session.background_since=null;
  // La actividad nunca extiende el límite absoluto de 12 horas.
  // Conservar expires_at, incluido un límite anterior al máximo absoluto.

  const saved=saveSession(session);
  if(saved) lastActivityWrite=current;
  return saved;
}

function logoutGuardActive(){
  try{
    // El cierre manual permanece activo hasta que createSession()
    // complete un nuevo login. Así una PWA restaurada por iOS no puede
    // volver a mostrar app.html pasado un tiempo desde el cierre.
    return !!localStorage.getItem(LOGOUT_GUARD_KEY);
  }catch(error){
    return false;
  }
}

function markLoggedOut(){
  try{ localStorage.setItem(LOGOUT_GUARD_KEY,String(now())); }catch(error){}
}

function clearLogoutGuard(){
  try{ localStorage.removeItem(LOGOUT_GUARD_KEY); }catch(error){}
}

function createSession(usuario){
  if(paginaSustituida())return false;
  clearLogoutGuard();
  if(!usuario || usuario.id===null || usuario.id===undefined || !usuario.usuario){
    return false;
  }

  if(window.ZENTRYX_SECURITY && typeof window.ZENTRYX_SECURITY.clearSessionPin==="function"){
    window.ZENTRYX_SECURITY.clearSessionPin();
  }

  const current=now();
  const session={
    id:String(usuario.id),
    usuario:String(usuario.usuario).trim(),
    nombre:String(usuario.nombre || usuario.usuario).trim(),
    rol:String(usuario.rol || "Usuario").trim(),
    empresa_id:usuario.empresa_id || "demo",
    permisos:usuario.permisos && typeof usuario.permisos==="object" ? usuario.permisos : {},
    created_at:current,
    last_activity:current,
    expires_at:current+MAX_SESSION_MS,
    inicio:new Date(current).toISOString(),
    actividad:new Date(current).toISOString(),
    session_id:createRandomId("zx_"),
    dispositivo_id:getDeviceId()
  };

  const sessionSaved=saveRaw(SESSION_KEY,session);
  const userSaved=saveRaw(USER_KEY,sanitizeLocalUser(usuario));

  if(!sessionSaved || !userSaved){
    clearSession({broadcast:false});
    return false;
  }

  lastActivityWrite=current;
  broadcastSessionEvent("login");
  return true;
}

function redirect(url){
  if(redirecting) return;
  redirecting=true;

  try{
    location.replace(url);
  }catch(error){
    location.href=url;
  }
}

function logout(){
  if(paginaSustituida()){salirPaginaSustituida();return;}
  markLoggedOut();
  clearSession();
  redirect("index.html?logout=1&v="+ZX_APP_VERSION+"&t="+Date.now());
}

function endInvalidSession(reason){
  const status=sessionStatus();
  if(status.reason==="session_replaced"){salirPaginaSustituida();return;}
  saveSessionDiagnostic(reason || status.reason || "invalid",{
    status_reason:status.reason || "unknown",
    has_session:!!status.session,
    created_at:status.session ? status.session.created_at : null,
    last_activity:status.session ? status.session.last_activity : null,
    background_since:status.session ? status.session.background_since : null
  });
  clearSession({broadcast:true});
  redirect("index.html?expired=1&reason="+encodeURIComponent(reason || status.reason || "invalid")+"&v="+ZX_APP_VERSION+"&t="+Date.now());
}

function protectApp(){
  if(!isAppPage()) return true;

  if(logoutGuardActive()){
    clearSession({broadcast:false});
    redirect("index.html?logout=1&v="+ZX_APP_VERSION+"&t="+Date.now());
    return false;
  }

  const status=sessionStatus();
  if(!status.valid){
    endInvalidSession("protect_app_"+status.reason);
    return false;
  }

  return true;
}

function protectLogin(){
  if(!isLoginPage()) return false;

  let forced=false;
  try{ forced=new URLSearchParams(location.search).get("logout")==="1"; }catch(error){}
  if(forced || logoutGuardActive()){
    clearSession({broadcast:false});
    return false;
  }

  const status=sessionStatus();
  if(status.valid){
    updateActivity(true);
    redirect(APP_URL);
    return true;
  }

  if(status.reason!=="missing"){
    saveSessionDiagnostic("login_"+status.reason,{
      status_reason:status.reason,
      has_session:!!status.session,
      created_at:status.session ? status.session.created_at : null,
      last_activity:status.session ? status.session.last_activity : null,
      background_since:status.session ? status.session.background_since : null
    });
    clearSession({broadcast:false});
  }

  return false;
}

function recordUserActivity(){
  if(isAppPage()) updateActivity(false);
}

function startActivityControl(){
  if(activityControlStarted) return;
  activityControlStarted=true;

  ["pointerdown","touchstart","keydown","input","change"].forEach(function(eventName){
    // capture:true evita perder actividad cuando un modal o módulo detiene
    // la propagación del evento antes de llegar a document.
    document.addEventListener(eventName,recordUserActivity,{passive:true,capture:true});
  });

  document.addEventListener("visibilitychange",function(){
    if(document.hidden){
      markBackgroundStart();
      return;
    }

    if(isAppPage()){
      resumeFromBackground();
      if(!sessionValid()){
        endInvalidSession("resume_invalid");
        return;
      }
      updateActivity(true);
    }
  });

  window.addEventListener("pagehide",function(){
    markBackgroundStart();
  });

  window.addEventListener("pageshow",function(){
    if(isAppPage()){
      resumeFromBackground();
      if(!sessionValid()){
        endInvalidSession("pageshow_invalid");
        return;
      }
      updateActivity(true);
    }
  });

  window.addEventListener("storage",function(event){
    if(event.key===SESSION_KEY && isAppPage()){
      if(paginaSustituida()){salirPaginaSustituida();return;}
      if(!event.newValue){redirect(LOGIN_URL);return;}
    }

    if(event.key===SESSION_EVENT_KEY && event.newValue){
      const data=(function(){
        try{return JSON.parse(event.newValue);}catch(error){return null;}
      })();

      if(data && data.type==="logout" && isAppPage()){
        redirect(LOGIN_URL);
      }
    }
  });

  window.setInterval(function(){
    // Safari/iOS puede congelar temporizadores y ejecutarlos juntos al volver.
    // Nunca se invalida una sesión mientras la PWA está oculta.
    if(document.hidden) return;
    if(isAppPage() && !sessionValid()) endInvalidSession("periodic_invalid");
  },VALIDATION_INTERVAL_MS);
}

window.ZENTRYX_createSession=createSession;
window.ZENTRYX_logout=logout;
window.ZENTRYX_endInvalidSession=endInvalidSession;
window.ZENTRYX_resumeSession=resumeFromBackground;
window.ZENTRYX_sessionValid=sessionValid;
window.ZENTRYX_sessionStatus=sessionStatus;
window.ZENTRYX_readSession=leerSesionPagina;
window.ZENTRYX_saveSession=saveSession;
window.ZENTRYX_clearSession=clearSession;
window.ZENTRYX_updateActivity=updateActivity;
window.ZENTRYX_getDeviceId=getDeviceId;
window.ZENTRYX_sanitizeLocalUser=sanitizeLocalUser;
window.ZENTRYX_logoutGuardActive=logoutGuardActive;

sanitizeStoredUser();
if(isAppPage())identidadPagina=firmaPagina(readSession());
// Si iOS mató el proceso mientras estaba en segundo plano, al reconstruir la
// PWA esta marca permite reanudar sin contar el tiempo suspendido como inactividad.
if(!document.hidden) resumeFromBackground();
protectApp();
protectLogin();
startActivityControl();

window.addEventListener("pageshow",function(){
  if(isAppPage() && logoutGuardActive()){
    clearSession({broadcast:false});
    redirect("index.html?logout=1&v="+ZX_APP_VERSION+"&t="+Date.now());
  }
});

console.log("Zentryx session.js V"+ZX_VERSION+" cargado");

})();
