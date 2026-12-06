// Autorización del emisor local por las cuentas existentes de Pruebas.
// Solo lectura. La RPC existente verifica auth.sessions, vínculo, usuario activo y módulos.
// No utiliza credenciales de administrador ni confía en identidades del navegador.
import {crearVerificador} from "./transporte_recuperacion_v1001.mjs";
import {crearAdaptadorHistorial} from "../../pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs";
export const ZX_VERSION="1001";
const BASE="https://vgjojudvojnhmnmmlhnz.supabase.co",RPC="zx_historial_movimientos_pruebas_v1";
const fallo=()=>Object.assign(Error("ZX_EMISION_DENEGADA"),{codigo:"ZX_EMISION_DENEGADA"});
export function crearAutorizadorPermisoPruebas({fetcher,clavePublica,decodificar,reloj=()=>Date.now()}){
 if(typeof fetcher!=="function"||typeof clavePublica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(clavePublica)||typeof decodificar!=="function"||typeof reloj!=="function")throw fallo();
 const verificar=crearVerificador({fetcher,clavePublica,decodificar,ahora:()=>Math.floor(reloj()/1000)});
 return async token=>{
  try{
   const c=await verificar(token);
   const s={entorno:"pruebas",propietario:c.sub,generacion:c.session_id,vigente:true};
   // El adaptador valida identidad, frescura y estructura completa del historial.
   const historial=crearAdaptadorHistorial({sesion:()=>s,ahora:()=>new Date(reloj()).toISOString(),rpc:async(nombre,body,g)=>{
    if(nombre!==RPC||Object.keys(body).length!==0||g!==s.generacion)throw fallo();
    const r=await fetcher(BASE+"/rest/v1/rpc/"+RPC,{method:"POST",headers:{apikey:clavePublica,Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
    if(!r.ok||r.redirected)throw fallo();
    return r.json();
   }});
   await historial.cargar();
   const a=historial.cuenta();
   if(!a||a.propietario!==c.sub||a.generacion!==c.session_id||a.empresa_id!=="allcalor-pruebas")throw fallo();
   return {entorno:"pruebas",empresa_id:a.empresa_id,propietario:a.propietario,usuario_id:a.usuario_id,sesion_id:c.session_id,sesion_vigente:true,fichaje_autorizado:true};
  }catch{throw fallo();}
 };
}
