// ZX cola local de cotejo V1001. Independiente del backend y exclusiva de Pruebas.
// No realiza escrituras remotas, no elimina copias y no guarda tokens.
export const ZX_VERSION="1001";
const DB="zx_fichaje_cotejo_pruebas_v1",STORE="jornadas",ENV="pruebas";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fecha=/^\d{4}-\d{2}-\d{2}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const keys=(v,k)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===k.slice().sort().join(",");
const clone=v=>JSON.parse(JSON.stringify(v));
const error=c=>Object.assign(Error(c),{codigo:c});
function normalizar(j){
 if(!keys(j,["id","fecha","festivo","eventos"])||typeof j.id!=="string"||!uuid.test(j.id)||typeof j.fecha!=="string"||!fecha.test(j.fecha)||j.festivo!==false||!Array.isArray(j.eventos)||j.eventos.length!==2)throw error("ZX_JORNADA_NO_ADMITIDA");
 const [a,b]=j.eventos;
 if(![a,b].every(e=>keys(e,["id","tipo","fecha"])&&typeof e.id==="string"&&uuid.test(e.id)&&typeof e.fecha==="string"&&iso.test(e.fecha)&&Number.isFinite(Date.parse(e.fecha))&&new Date(e.fecha).toISOString()===e.fecha)||a.tipo!=="entrada"||b.tipo!=="salida"||Date.parse(a.fecha)>=Date.parse(b.fecha)||new Set([j.id,a.id,b.id]).size!==3)throw error("ZX_JORNADA_NO_ADMITIDA");
 const local=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
 if(local(a.fecha)!==j.fecha||local(b.fecha)!==j.fecha||j.fecha<"2026-11-30"||j.fecha>"2026-12-03")throw error("ZX_FUERA_PILOTO");
 return {id:j.id,fecha:j.fecha,festivo:false,eventos:[a,b].map(e=>({id:e.id,tipo:e.tipo,fecha:e.fecha}))};
}
const firma=v=>JSON.stringify(normalizar(v));
function cuenta(s){if(s?.entorno!==ENV||typeof s.propietario!=="string"||!uuid.test(s.propietario)||typeof s.generacion!=="string"||!s.generacion)throw error("ZX_SESION_INVALIDA");return s.propietario;}
export function crearAlmacen(indexedDB){
 if(!indexedDB||typeof indexedDB.open!=="function")throw error("ZX_ALMACEN_NO_DISPONIBLE");
 const abrir=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  let cancelado=false;
  req.onupgradeneeded=()=>{const s=req.result.createObjectStore(STORE,{keyPath:["propietario","id"]});s.createIndex("propietario","propietario",{unique:false});};
  req.onerror=()=>reject(error("ZX_ALMACEN_NO_DISPONIBLE"));
  req.onblocked=()=>{cancelado=true;reject(error("ZX_ALMACEN_BLOQUEADO"));};
  req.onsuccess=()=>{if(cancelado){req.result.close();return;}resolve(req.result);};
 });
 async function guardar(propietario,jornada){
  const db=await abrir();
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction(STORE,"readwrite"),s=tx.objectStore(STORE),r=s.get([propietario,jornada.id]);
   let resultado,causa;
   r.onsuccess=()=>{
    try{
     if(r.result){if(firma(r.result.jornada)!==firma(jornada))throw error("ZX_COPIA_EN_CONFLICTO");resultado="existente";return;}
     s.add({propietario,id:jornada.id,jornada:clone(jornada)});resultado="guardada";
    }catch(e){causa=e;tx.abort();}
   };
   tx.oncomplete=()=>resolve(resultado);
   tx.onabort=()=>reject(causa||error("ZX_GUARDADO_LOCAL_NO_CONFIRMADO"));
   tx.onerror=()=>{};
  });}finally{db.close();}
 }
 async function listar(propietario){
  const db=await abrir();
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).index("propietario").getAll(propietario);
   let filas;r.onsuccess=()=>{filas=r.result;};
   tx.oncomplete=()=>resolve(filas.map(f=>clone(f.jornada)));
   tx.onabort=()=>reject(error("ZX_LECTURA_LOCAL_NO_CONFIRMADA"));
   tx.onerror=()=>{};
  });}finally{db.close();}
 }
 return Object.freeze({guardar,listar});
}
export function crearCola({almacen,sesion,cotejar,online=()=>true}){
 if(typeof almacen?.guardar!=="function"||typeof almacen?.listar!=="function"||typeof sesion!=="function"||typeof cotejar!=="function")throw error("ZX_DEPENDENCIAS_INVALIDAS");
 let enCurso=null;
 function vigente(s){const a=sesion();return a?.entorno===ENV&&a.propietario===s.propietario&&a.generacion===s.generacion;}
 async function guardar(j){
  const s=clone(sesion()),p=cuenta(s),n=normalizar(j);
  const r=await almacen.guardar(p,n);
  if(!vigente(s))throw error("ZX_SESION_MODIFICADA");
  if(!["guardada","existente"].includes(r))throw error("ZX_GUARDADO_LOCAL_NO_CONFIRMADO");
  return {id:n.id,estado:"conservada_localmente"};
 }
 async function ejecutar(s){
  const p=cuenta(s),filas=await almacen.listar(p),resultados=[];
  if(!vigente(s))throw error("ZX_SESION_MODIFICADA");
  // Se conservan incluso las copias ya cotejadas. El estado se recalcula en cada lectura.
  for(const item of filas){
   if(!vigente(s))throw error("ZX_SESION_MODIFICADA");
   const j=normalizar(item);
   if(!online()){resultados.push({id:j.id,fecha:j.fecha,estado:"sin_conexion"});continue;}
   let r;
   try{r=await cotejar(clone(j),s.generacion);}catch{
    if(!vigente(s))throw error("ZX_SESION_MODIFICADA");
    resultados.push({id:j.id,fecha:j.fecha,estado:"pendiente_cotejo"});continue;
   }
   if(!vigente(s))throw error("ZX_SESION_MODIFICADA");
   const estado=r?.version===1&&r.id_local===j.id&&r.fecha===j.fecha&&r.borrado_local_permitido===false&&r.sincronizacion_dispositivo_verificada===false&&["coincide","sin_registro","revisar"].includes(r.estado)?r.estado:"pendiente_cotejo";
   resultados.push({id:j.id,fecha:j.fecha,estado});
  }
  return {version:ZX_VERSION,resultados,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false};
 }
 function sincronizar(){
  const s=clone(sesion());cuenta(s);
  if(enCurso){if(enCurso.propietario!==s.propietario||enCurso.generacion!==s.generacion)return Promise.reject(error("ZX_SESION_MODIFICADA"));return enCurso.promesa;}
  const promesa=ejecutar(s).finally(()=>{enCurso=null;});enCurso={propietario:s.propietario,generacion:s.generacion,promesa};return promesa;
 }
 return Object.freeze({guardar,sincronizar});
}
