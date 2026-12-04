// ZX coordinación de sincronización V1001. Candidato sin publicación.
// El almacén conserva todos los movimientos, incluso los cotejados.
// No contiene credenciales ni implementa endpoints; las dependencias deben
// proceder de la sesión y el almacén autorizados, no de campos del formulario.
import {planificar} from "./plan_movimientos_v1001.mjs";
import {fechaLocal} from "../../original-v1001/motor.mjs";
import {instanteFichaje} from "../../original-v1001/estado.mjs";
export const ZX_VERSION="1001";
const copia=x=>JSON.parse(JSON.stringify(x));
const mismo=(a,b)=>a?.entorno==="pruebas"&&b?.entorno==="pruebas"&&a.propietario===b.propietario&&a.usuario_id===b.usuario_id&&a.empresa_id===b.empresa_id&&a.generacion===b.generacion;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const cuentaValida=s=>s?.entorno==="pruebas"&&uuid.test(s.propietario||"")&&uuid.test(s.usuario_id||"")&&s.empresa_id==="allcalor-pruebas"&&typeof s.generacion==="string"&&!!s.generacion;
const estado=(codigo,datos={})=>({version:ZX_VERSION,codigo,...datos,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false});
export function crearCoordinador({sesion,leerLocal,leerServidor,enviar,online=()=>true,ahora=()=>new Date().toISOString(),habilitar=false}){
 if([sesion,leerLocal,leerServidor,enviar,online,ahora].some(f=>typeof f!=="function"))throw Error("ZX_DEPENDENCIAS_INVALIDAS");
 let tarea=null;
 async function ejecutar(s){
  const vigente=()=>mismo(s,sesion());
  const cargar=async()=>{
   if(!vigente())throw Error("ZX_SESION_MODIFICADA");
   const l=copia(await leerLocal(copia(s)));
   if(!vigente())throw Error("ZX_SESION_MODIFICADA");
   if(!online())throw Error("ZX_SIN_CONEXION");
   const r=copia(await leerServidor(copia(s)));
   if(!vigente())throw Error("ZX_SESION_MODIFICADA");
   const tiempo=instanteFichaje(ahora()).micro,leido=instanteFichaje(r?.leida_en).micro;
   if(leido>tiempo||tiempo-leido>30000000n)throw Error("ZX_LECTURA_CADUCADA");
   if(r.escritura_permitida!==false||r.borrado_local_permitido!==false||r.sincronizacion_dispositivo_verificada!==false)throw Error("ZX_LECTURA_NO_VERIFICADA");
   return {local:l.local,servidor:r,plan:planificar({local:l.local,servidor:r,cuenta:s,vinculaciones:l.vinculaciones})};
  };
  if(!online())return estado("ZX_SIN_CONEXION");
  try{
   const a=await cargar();
   if(a.plan.bloqueo)return estado(a.plan.bloqueo);
   const p=a.plan.siguiente;
   if(!p)return estado("ZX_HISTORIAL_COINCIDE",{pendientes:0});
   if(habilitar!==true)return estado("ZX_ESCRITURA_DESACTIVADA",{pendientes:a.plan.filas.filter(f=>f.estado==="pendiente").length});
   const j=a.local.jornadas.find(x=>x.id===p.jornada_id);
   const n=j.eventos.findIndex(e=>e.id===p.operacion_id),prev=j.eventos[n-1];
   // Los transportes actuales solo admiten nuevas operaciones del día de Madrid.
   // No transformar una jornada anterior en movimientos de hoy.
   const reloj=ahora();
   if(p.fecha_jornada!==fechaLocal(reloj)||fechaLocal(p.fecha)!==p.fecha_jornada||instanteFichaje(p.fecha).micro>instanteFichaje(reloj).micro)return estado("ZX_RECUPERACION_HISTORICA_REQUERIDA");
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(p.fecha))return estado("ZX_PRECISION_REQUIERE_REVISION");
   const body={jornada_id:p.jornada_id,operacion_id:p.operacion_id,fecha:p.fecha};
   let ruta;
   if(p.tipo==="entrada"){
    // Una segunda entrada necesita confirmación expresa; no inferirla de la copia.
    if(a.local.jornadas.some(x=>x.id!==j.id&&x.fecha===j.fecha&&a.local.jornadas.indexOf(x)<a.local.jornadas.indexOf(j)))return estado("ZX_CONTINUACION_REQUIERE_CONFIRMACION");
    ruta="apertura";body.confirmar_continuacion=false;
   }else{
    if(n<1||!prev||!a.plan.filas.some(f=>f.operacion_id===prev.id&&f.jornada_id===j.id&&f.estado==="confirmado"))return estado("ZX_HISTORIAL_NO_VERIFICADO");
    body.previo_id=prev.id;ruta=p.tipo==="salida"?"cierre":"pausas";
    if(ruta==="pausas")body.tipo=p.tipo;
   }
   if(!vigente())return estado("ZX_SESION_MODIFICADA");
   if(!online())return estado("ZX_SIN_CONEXION");
   // Una única operación por ejecución. Aunque se pierda la respuesta, no reenviar
   // sin volver a leer el servidor y comprobar los mismos identificadores.
   let respuesta=null;
   try{respuesta=await enviar(ruta,copia(body),copia(s));}catch{}
   if(!vigente())return estado("ZX_SESION_MODIFICADA");
   if(!online())return estado("ZX_CONFIRMACION_PENDIENTE");
   let b;
   try{b=await cargar();}catch{return estado("ZX_CONFIRMACION_PENDIENTE");}
   if(b.plan.bloqueo)return estado(b.plan.bloqueo);
   const confirmado=b.plan.filas.some(f=>f.estado==="confirmado"&&f.operacion_id===p.operacion_id&&f.jornada_id===p.jornada_id&&f.tipo===p.tipo&&instanteFichaje(f.fecha).micro===instanteFichaje(p.fecha).micro);
   if(!confirmado)return estado("ZX_CONFIRMACION_PENDIENTE",{respuesta_recibida:respuesta?.body?.guardado===true});
   return estado("ZX_MOVIMIENTO_COTEJADO",{operacion_id:p.operacion_id,pendientes:b.plan.filas.filter(f=>f.estado==="pendiente").length});
  }catch(e){return estado(["ZX_SESION_MODIFICADA","ZX_SIN_CONEXION","ZX_LECTURA_CADUCADA","ZX_LECTURA_NO_VERIFICADA"].includes(e?.message)?e.message:"ZX_REVISION_REQUERIDA");}
 }
 function sincronizar(){
  const s=copia(sesion()??null);
  if(!cuentaValida(s))return Promise.resolve(estado("ZX_SESION_INVALIDA"));
  if(tarea)return mismo(s,tarea.s)?tarea.p:Promise.resolve(estado("ZX_SESION_MODIFICADA"));
  const p=ejecutar(s).finally(()=>{if(tarea?.p===p)tarea=null;});
  tarea={s,p};return p;
 }
 return Object.freeze({sincronizar});
}
