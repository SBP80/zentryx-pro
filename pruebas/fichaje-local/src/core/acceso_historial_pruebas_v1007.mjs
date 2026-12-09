// ZX Fichaje V1001: acceso HTTP autenticado exclusivamente a Pruebas.
// Sin persistir credenciales, sin refresco de sesión ni llamadas de escritura.
export const ZX_VERSION="1007";
const BASE="https://vgjojudvojnhmnmmlhnz.supabase.co";
const RPC="zx_historial_movimientos_pruebas_v1";
const RPC_PROPIO="zx_historial_propio_pruebas_v1";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const fallo=c=>Object.assign(Error(c),{codigo:c});
export function crearAccesoHistorialPruebas(opciones){
 return crearAcceso(opciones,RPC);
}
export function crearAccesoHistorialPropioPruebas({clavePublica,fetcher,reloj}){
 const {entrar,cerrarLocal,sesion,rpc}=crearAcceso({clavePublica,fetcher,reloj},RPC_PROPIO);
 return Object.freeze({entrar,cerrarLocal,sesion,rpc});
}
export function crearAccesoHistorialIntegradoPruebas(opciones){
 return crearAcceso(opciones,RPC,true);
}
function crearAcceso({clavePublica,fetcher=globalThis.fetch?.bind(globalThis),reloj=()=>Date.now(),origenEmisor=null},nombreRpc,historialIntegrado=false){
 if(typeof clavePublica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(clavePublica)||typeof fetcher!=="function"||typeof reloj!=="function")throw fallo("ZX_CONFIG_INVALIDA");
 if(origenEmisor!==null&&(typeof origenEmisor!=="string"||!origenEmisor.startsWith("https://")||new URL(origenEmisor).origin!==origenEmisor||globalThis.location?.origin!==origenEmisor))throw fallo("ZX_CONFIG_INVALIDA");
 let generacion=0,actual=null;
 const ahora=()=>{const t=reloj();if(!Number.isSafeInteger(t)||t<0)throw fallo("ZX_RELOJ_INVALIDO");return t;};
 function cerrarLocal(){generacion++;actual=null;}
 function vigente(){return actual!==null&&ahora()>=actual.inicio&&ahora()<actual.vence;}
 function sesion(){return vigente()?{entorno:"pruebas",propietario:actual.propietario,generacion:String(generacion),vigente:true}:null;}
 function exigir(g,s){if(g!==generacion||actual!==s||!vigente())throw fallo("ZX_SESION_MODIFICADA");}
 async function peticion(ruta,body,token){
  const headers={apikey:clavePublica,"Content-Type":"application/json",Accept:"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  try{return await fetcher(BASE+ruta,{method:"POST",headers,body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}catch{throw fallo("ZX_CONEXION_NO_DISPONIBLE");}
 }
 async function datos(r){try{return await r.json();}catch{throw fallo("ZX_RESPUESTA_INVALIDA");}}
 async function entrar(correo,clave){
  cerrarLocal();const g=generacion,inicio=ahora();
  if(typeof correo!=="string"||!correo.trim()||correo.length>320||typeof clave!=="string"||!clave||clave.length>4096)throw fallo("ZX_ACCESO_INVALIDO");
  const r=await peticion("/auth/v1/token?grant_type=password",{email:correo.trim(),password:clave});
  if(g!==generacion)throw fallo("ZX_SESION_MODIFICADA");
  if(!r.ok)throw fallo("ZX_ACCESO_RECHAZADO");
  const s=await datos(r);
  if(g!==generacion)throw fallo("ZX_SESION_MODIFICADA");
  if(!uuid.test(s?.user?.id||"")||s.user.is_anonymous!==false||s.user.role!=="authenticated"||typeof s.access_token!=="string"||s.access_token.length>8192||!jwt.test(s.access_token)||!Number.isSafeInteger(s.expires_in)||s.expires_in<=0)throw fallo("ZX_ACCESO_INVALIDO");
  const vence=inicio+s.expires_in*1000,t=ahora();
  if(!Number.isSafeInteger(vence)||t<inicio||t>=vence)throw fallo("ZX_SESION_CADUCADA");
  actual={propietario:s.user.id,token:s.access_token,inicio,vence};
  return sesion();
 }
 async function rpc(nombre,body,g){
  if((nombre!==nombreRpc&&!(historialIntegrado&&nombre===RPC_PROPIO))||!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==0)throw fallo("ZX_RPC_NO_AUTORIZADA");
  const s=actual,n=generacion;
  if(g!==String(n)||!vigente())throw fallo("ZX_SESION_INVALIDA");
  const r=await peticion("/rest/v1/rpc/"+nombre,{},s.token);
  exigir(n,s);
  // Solo la denegación de elegibilidad del RPC del piloto abre la consulta de trabajadores.
  if(historialIntegrado&&nombre===RPC&&r.status===403){
   const d=await datos(r).catch(()=>null);exigir(n,s);
   if(d?.code==="42501"&&d.message==="Sesion o permiso no valido")throw fallo("ZX_HISTORIAL_PILOTO_DENEGADO");
  }
  if(!r.ok){if(r.status===401||r.status===403){cerrarLocal();throw fallo("ZX_SESION_INVALIDA");}throw fallo("ZX_LECTURA_NO_DISPONIBLE");}
  const d=await datos(r);exigir(n,s);return d;
 }
 async function permisoLocal(body,g){
  const s=actual,n=generacion;
  if(!origenEmisor||g!==String(n)||!vigente()||!["preparar","confirmar"].includes(body?.accion))throw fallo("ZX_SESION_INVALIDA");
  let r;try{r=await fetcher(origenEmisor+"/api/fichaje/permiso-local",{method:"POST",headers:{Authorization:"Bearer "+s.token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}catch{throw fallo("ZX_CONEXION_NO_DISPONIBLE");}
  exigir(n,s);
  if(!r.ok||r.redirected){if(r.status===401)cerrarLocal();throw fallo("ZX_EMISION_DENEGADA");}
  const d=await datos(r);exigir(n,s);return d;
 }
 async function recuperacion(body,g){
  const s=actual,n=generacion;
  if(!origenEmisor||g!==String(n)||!vigente()||!["revisar","confirmar"].includes(body?.accion))throw fallo("ZX_SESION_INVALIDA");
  let r;try{r=await fetcher(origenEmisor+"/api/fichaje/recuperacion-jornada",{method:"POST",headers:{Authorization:"Bearer "+s.token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"same-origin",redirect:"error",referrerPolicy:"no-referrer"});}catch{throw fallo("ZX_CONEXION_NO_DISPONIBLE");}
  exigir(n,s);if(r.redirected)throw fallo("ZX_RESPUESTA_INVALIDA");
  if(r.status===401){cerrarLocal();throw fallo("ZX_SESION_INVALIDA");}
  const d=await datos(r);exigir(n,s);if(d?.version!=="1002"||typeof d.codigo!=="string")throw fallo("ZX_RESPUESTA_INVALIDA");
  return {status:r.status,body:d};
 }
 return Object.freeze({entrar,cerrarLocal,sesion,rpc,permisoLocal,recuperacion});
}
