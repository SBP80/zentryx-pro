// Candidato aislado V1001. La sesión local NO autentica ante el servidor.
import {crearVerificadorPermiso} from "./permiso_local_v1001.mjs";
import {crearVerificadorPresencia} from "./verificador_presencia_local_v1001.mjs";
export const ZX_VERSION="1001";
const fallo=()=>Object.assign(Error("ZX_SESION_LOCAL_DENEGADA"),{codigo:"ZX_SESION_LOCAL_DENEGADA"});
export function crearSesionLocal({origen,emisorId,claveEmisorSPKI,crypto=globalThis.crypto,reloj=()=>Date.now()}){
 let ultimo=-1,relojInvalido=false,generacion=0,pendiente=null,activa=null;
 function ahora(){
  const t=reloj();
  if(relojInvalido||!Number.isSafeInteger(t)||t<0||t<ultimo){relojInvalido=true;throw fallo();}
  ultimo=t;return t;
 }
 const permisos=crearVerificadorPermiso({origen,emisorId,claveEmisorSPKI,crypto,reloj:ahora});
 function cerrar(){generacion++;pendiente?.presencia.cancelar();pendiente=null;activa=null;}
 function vigente(p){const t=ahora();if(t<p.emitidoMs||t>=p.venceMs)throw fallo();return t;}
 async function preparar(sobre,cuentaEsperada){
  cerrar();const g=generacion;
  try{
   ahora();
   const p=await permisos.verificar(sobre,cuentaEsperada);
   if(g!==generacion)throw fallo();vigente(p);
   const presencia=crearVerificadorPresencia({origen,credencialId:p.credencialId,clavePublicaSPKI:p.clavePublicaSPKI,crypto,reloj:ahora});
   const opciones=presencia.solicitar();
   pendiente={p,presencia,g};
   return opciones;
  }catch{if(g===generacion)cerrar();throw fallo();}
 }
 async function confirmar(asercion){
  const solicitud=pendiente;
  if(!solicitud)throw fallo();
  pendiente=null;
  const {p,presencia,g}=solicitud;
  try{
   vigente(p);
   const prueba=await presencia.verificar(asercion);
   if(g!==generacion||prueba.presenciaVerificada!==true||prueba.soloLocal!==true)throw fallo();
   const t=vigente(p);
   activa=Object.freeze({cuenta:Object.freeze({...p.cuenta}),permisoId:p.permisoId,origen,verificadoMs:t,venceMs:p.venceMs,soloLocal:true,sesionServidor:false,envioPermitido:false});
   return activa;
  }catch{if(g===generacion)cerrar();throw fallo();}
 }
 function consultar(){
  if(!activa)return null;
  try{if(ahora()>=activa.venceMs){cerrar();return null;}return activa;}catch{cerrar();return null;}
 }
 return Object.freeze({preparar,confirmar,consultar,cerrar});
}
