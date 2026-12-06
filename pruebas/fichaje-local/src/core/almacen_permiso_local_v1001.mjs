// Candidato de almacenamiento de permisos firmados. No guarda tokens ni contraseñas.
// El contexto online debe proceder de la sesión verificada; nunca de un formulario.
// No borra el registro de movimientos ni concede autorización de servidor.
import {crearVerificadorPermiso} from "./permiso_local_v1001.mjs";
export const ZX_VERSION="1001";
const DB="zx_fichaje_permisos_pruebas_v1",STORE="permisos";
const fallo=()=>Object.assign(Error("ZX_PERMISO_ALMACEN_DENEGADO"),{codigo:"ZX_PERMISO_ALMACEN_DENEGADO"});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const campos=["empresa_id","entorno","propietario","usuario_id"];
const copia=v=>JSON.parse(JSON.stringify(v));
function cuentaValida(c){
 if(!c||Object.keys(c).sort().join(",")!==campos.join(",")||c.entorno!=="pruebas"||c.empresa_id!=="allcalor-pruebas"||!uuid.test(c.propietario)||!uuid.test(c.usuario_id))throw fallo();
 return {entorno:c.entorno,empresa_id:c.empresa_id,propietario:c.propietario,usuario_id:c.usuario_id};
}
const misma=(a,b)=>a&&b&&campos.every(k=>a[k]===b[k]);
export function crearAlmacenPermisoLocal({indexedDB,origen,emisorId,claveEmisorSPKI,sesionOnline,crypto=globalThis.crypto,reloj=()=>Date.now()}){
 if(typeof indexedDB?.open!=="function"||typeof sesionOnline!=="function")throw fallo();
 const verificador=crearVerificadorPermiso({origen,emisorId,claveEmisorSPKI,crypto,reloj});
 const clave=c=>JSON.stringify([origen,c.entorno,c.empresa_id,c.propietario,c.usuario_id]);
 function ahora(){const t=reloj();if(!Number.isSafeInteger(t)||t<0)throw fallo();return t;}
 function online(c){const s=sesionOnline();if(!misma(c,s)||s.vigente!==true||typeof s.generacion!=="string"||!s.generacion)throw fallo();return s.generacion;}
 function abrir(){return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);let cancel=false;
  req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
  req.onerror=()=>reject(fallo());req.onblocked=()=>{cancel=true;reject(fallo());};
  req.onsuccess=()=>{if(cancel){req.result.close();return;}req.result.onversionchange=()=>req.result.close();resolve(req.result);};
 });}
 async function operar(c,fn){
  const db=await abrir();try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction(STORE,"readwrite"),s=tx.objectStore(STORE),k=clave(c),q=s.get(k);let result;
   q.onsuccess=()=>{try{const r=q.result??null;
    if(r&&(!misma(c,r.cuenta)||r.origen!==origen||r.version!==1||!Number.isSafeInteger(r.reloj)||!Number.isSafeInteger(r.emitido)||r.reloj<r.emitido||!uuid.test(r.permisoId)||typeof r.revocado!=="boolean"))throw fallo();
    result=fn(r,(v)=>s.put(v,k));
   }catch{tx.abort();}};
   tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(fallo());tx.onerror=()=>{};
  });}finally{db.close();}
 }
 async function instalar(sobre,cuenta){
  const c=cuentaValida(cuenta),g=online(c),s=copia(sobre);
  const a=await verificador.verificar(s,c);
  return operar(c,(r,guardar)=>{
   const t=ahora();
   if(online(c)!==g||t<a.emitidoMs||t>=a.venceMs||r&&(t<r.reloj||a.emitidoMs<=r.emitido))throw fallo();
   guardar({version:1,origen,cuenta:c,permisoId:a.permisoId,emitido:a.emitidoMs,vence:a.venceMs,reloj:t,revocado:false,sobre:s});
   return {permisoId:a.permisoId,venceMs:a.venceMs};
  });
 }
 async function leer(cuenta){
  const c=cuentaValida(cuenta);
  const r=await operar(c,(r)=>{if(!r||r.revocado||ahora()<r.reloj||ahora()>=r.vence||!r.sobre)throw fallo();return copia(r);});
  const a=await verificador.verificar(r.sobre,c);
  if(a.permisoId!==r.permisoId||a.emitidoMs!==r.emitido||a.venceMs!==r.vence)throw fallo();
  // Comprobar de nuevo tras verificar firma: otro proceso pudo revocar o sustituir.
  await avanzar(c,a.permisoId,ahora());
  return {sobre:r.sobre,permisoId:r.permisoId,venceMs:r.vence};
 }
 async function avanzar(cuenta,permisoId,t){
  const c=cuentaValida(cuenta);
  return operar(c,(r,guardar)=>{
   if(!r||r.revocado||r.permisoId!==permisoId||!Number.isSafeInteger(t)||t<r.reloj||t>=r.vence||t>ahora())throw fallo();
   guardar({...r,reloj:t});return t;
  });
 }
 async function revocar(cuenta){
  const c=cuentaValida(cuenta);
  return operar(c,(r,guardar)=>{
   if(!r)return {revocado:false};
   // Mantener la marca temporal y el identificador, no restaurar el permiso anterior.
   const {sobre,...resto}=r;guardar({...resto,revocado:true});return {revocado:true};
  });
 }
 return Object.freeze({instalar,leer,revocar,avanzar});
}
