// ZX registro local vinculado V1001. Candidato de Pruebas.
// No toca el localStorage original ni las copias de cotejo. No envía datos.
// La sesión y leerServidor deben proceder del adaptador autorizado.
import {estadoInicial,revisar,registrar,fechaLocal} from "../../original-v1001/motor.mjs";
import {instanteFichaje} from "../../original-v1001/estado.mjs";
import {planificar} from "./plan_movimientos_v1001.mjs";
export const ZX_VERSION="1001";
const DB="zx_fichaje_movimientos_v1",STORE="cuentas";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=c=>Object.assign(Error(c),{codigo:c});
const keys=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===ks.slice().sort().join(",");
function cuenta(s){
 if(s?.entorno!=="pruebas"||s.empresa_id!=="allcalor-pruebas"||!uuid.test(s.propietario||"")||!uuid.test(s.usuario_id||"")||typeof s.generacion!=="string"||!s.generacion)throw fail("ZX_SESION_INVALIDA");
 return {entorno:s.entorno,propietario:s.propietario,usuario_id:s.usuario_id,empresa_id:s.empresa_id,generacion:s.generacion};
}
const identidad=s=>[s.entorno,s.empresa_id,s.propietario,s.usuario_id];
const misma=(a,b)=>a&&b&&JSON.stringify(identidad(a))===JSON.stringify(identidad(b))&&a.generacion===b.generacion;
function validarRegistro(r,s){
 if(!r||r.version!==1||JSON.stringify(r.cuenta)!==JSON.stringify(identidad(s))||!Array.isArray(r.vinculaciones))throw fail("ZX_REGISTRO_INVALIDO");
 revisar(r.local);
 // Verificar formato e identificadores con el mismo planificador de sincronización.
 const remoto={...s,version:1,cobertura_completa:true,otras_jornadas_abiertas:false,jornadas:r.local.jornadas};
 const p=planificar({local:r.local,servidor:remoto,cuenta:s,vinculaciones:r.vinculaciones});
 if(p.bloqueo||p.siguiente)throw fail("ZX_REGISTRO_INVALIDO");
 const eventos=new Map(r.local.jornadas.flatMap(j=>j.eventos.map(e=>[e.id,{j,e}])));
 for(const v of r.vinculaciones){
  const x=eventos.get(v.operacion_id);
  if(!x||v.jornada_id!==x.j.id||v.propietario!==s.propietario||v.usuario_id!==s.usuario_id||v.empresa_id!==s.empresa_id||v.tipo!==x.e.tipo||instanteFichaje(v.fecha).micro!==instanteFichaje(x.e.fecha).micro)throw fail("ZX_VINCULACION_INVALIDA");
 }
 return r;
}
export function crearRegistroVinculado({indexedDB,sesion,leerServidor,online=()=>true,ahora=()=>new Date().toISOString(),nuevoId=()=>crypto.randomUUID()}){
 if(typeof indexedDB?.open!=="function"||[sesion,leerServidor,online,ahora,nuevoId].some(f=>typeof f!=="function"))throw fail("ZX_DEPENDENCIAS_INVALIDAS");
 const vigente=s=>{try{return misma(s,cuenta(sesion()));}catch{return false;}};
 const exigir=s=>{if(!vigente(s))throw fail("ZX_SESION_MODIFICADA");};
 const abrir=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);let cancel=false;
  req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:"cuenta"});
  req.onerror=()=>reject(fail("ZX_ALMACEN_NO_DISPONIBLE"));
  req.onblocked=()=>{cancel=true;reject(fail("ZX_ALMACEN_BLOQUEADO"));};
  req.onsuccess=()=>{if(cancel){req.result.close();return;}req.result.onversionchange=()=>req.result.close();resolve(req.result);};
 });
 async function operar(s,modo,accion){
  exigir(s);
  const db=await abrir();
  try{
   exigir(s);
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,modo),store=tx.objectStore(STORE),req=store.get(identidad(s));let result,causa;
    req.onsuccess=()=>{
     try{
      exigir(s);
      const anterior=req.result===undefined?null:validarRegistro(req.result,s);
      result=accion(anterior,store);
     }catch(e){causa=e;tx.abort();}
    };
    tx.oncomplete=()=>{try{exigir(s);resolve(clone(result));}catch(e){reject(e);}};
    tx.onabort=()=>reject(causa||fail("ZX_GUARDADO_NO_CONFIRMADO"));
    tx.onerror=()=>{};
   });
  }finally{db.close();}
 }
 async function inicializar(){
  const s=cuenta(sesion());
  const existe=await operar(s,"readonly",r=>!!r);
  if(existe)return {estado:"existente"};
  if(!online())throw fail("ZX_PRIMERA_LECTURA_NECESARIA");
  const remote=clone(await leerServidor(clone(s)));
  exigir(s);
  const t=instanteFichaje(ahora()).micro,l=instanteFichaje(remote?.leida_en).micro;
  if(l>t||t-l>30000000n||remote.escritura_permitida!==false||remote.borrado_local_permitido!==false||remote.sincronizacion_dispositivo_verificada!==false)throw fail("ZX_LECTURA_NO_VERIFICADA");
  const local={...estadoInicial(),jornadas:remote.jornadas};
  const p=planificar({local,servidor:remote,cuenta:s,vinculaciones:[]});
  if(p.bloqueo||p.siguiente||local.jornadas.some(j=>j.eventos.some(e=>instanteFichaje(e.fecha).micro>t)))throw fail("ZX_HISTORIAL_NO_VERIFICADO");
  return operar(s,"readwrite",(r,store)=>{
   if(r)return {estado:"existente"};
   const nuevo={version:1,cuenta:identidad(s),local,vinculaciones:[]};
   validarRegistro(nuevo,s);store.add(nuevo);return {estado:"inicializado"};
  });
 }
 async function leerLocal(solicitud){
  const s=cuenta(sesion());
  if(solicitud!==undefined&&!misma(s,cuenta(solicitud)))throw fail("ZX_SESION_MODIFICADA");
  return operar(s,"readonly",r=>{
   if(!r)throw fail("ZX_PRIMERA_LECTURA_NECESARIA");
   return {local:r.local,vinculaciones:r.vinculaciones};
  });
 }
 async function marcar(tipo,opciones={}){
  const s=cuenta(sesion());
  if(!keys(opciones,[])&&!keys(opciones,["festivo"]))throw fail("ZX_PETICION_INVALIDA");
  if(opciones.festivo!==undefined&&typeof opciones.festivo!=="boolean")throw fail("ZX_PETICION_INVALIDA");
  const festivo=opciones.festivo;
  return operar(s,"readwrite",(r,store)=>{
   if(!r)throw fail("ZX_PRIMERA_LECTURA_NECESARIA");
   const fecha=ahora(),instante=instanteFichaje(fecha);
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(fecha)||new Date(fecha).toISOString()!==fecha)throw fail("ZX_RELOJ_INVALIDO");
   const st=revisar(r.local);
   if(st.ultimo!==null&&instante.micro<=st.ultimo)throw fail("ZX_RELOJ_INVALIDO");
   const id=nuevoId(),jornadaId=tipo==="entrada"?nuevoId():undefined;
   if(!uuid.test(id||"")||(tipo==="entrada"&&!uuid.test(jornadaId||"")))throw fail("ZX_OPERACION_INVALIDA");
   const previo=r.local.jornadas.find(j=>j.fecha===fechaLocal(fecha));
   const local=registrar(r.local,{tipo,fecha,id,jornadaId,festivo:previo?.festivo??festivo??false});
   const j=local.jornadas.at(-1),v={operacion_id:id,jornada_id:j.id,propietario:s.propietario,usuario_id:s.usuario_id,empresa_id:s.empresa_id,tipo,fecha};
   const nuevo={...r,local,vinculaciones:[...r.vinculaciones,v]};
   validarRegistro(nuevo,s);store.put(nuevo);
   return {estado:"guardado_local",operacion_id:id,jornada_id:j.id,fecha,tipo,confirmado_servidor:false};
  });
 }
 return Object.freeze({inicializar,leerLocal,marcar});
}
