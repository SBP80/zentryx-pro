// V1002 - Conservar clasificación festiva verificada en el resultado.
// V1001 - Plan de revisión de importaciones; no ejecuta INSERT, UPDATE ni DELETE.
// El llamador servidor debe autenticar al titular y leer todos los registros del día,
// incluidos movimientos por jornada y por fecha, extras y colisiones globales de UUID.
// Antes de cualquier escritura será obligatorio repetir las comprobaciones bajo bloqueo.
import {prepararRevisionLocal} from "../../src/core/fichaje_importacion_local.mjs";
import {instanteFichaje} from "../../src/core/fichaje_offline_estado.mjs";
export const ZX_VERSION="1002";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const entero=v=>Number.isSafeInteger(v)&&v>=0;
const fallo=c=>{throw Object.assign(Error(c),{codigo:c})};
const id=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const mismoInstante=(a,b)=>{try{return instanteFichaje(a).micro===instanteFichaje(b).micro}catch(_){return false}};
const centimos=v=>{if(typeof v!=="number"&&typeof v!=="string")return null;const t=String(v);if(!/^\d+(?:\.\d{1,2}0*)?$/.test(t))return null;const [e,d=""]=t.split(".");const n=Number(e)*100+Number(d.padEnd(2,"0").slice(0,2));return entero(n)?n:null};
function congelar(x){if(x&&typeof x==="object"){for(const v of Object.values(x))congelar(v);Object.freeze(x);}return x;}
function tramos(d,c){
 let restante=c.objetivoSeg;
 return d.jornadas.map(j=>{
  const objetivo=restante,extra=Math.max(0,j.trabajoSeg-objetivo);
  restante=Math.max(0,restante-j.trabajoSeg);
  const minutos=Math.floor(extra/60);
  return {...j,objetivoSeg:objetivo,extraSeg:extra,minutosExtra:minutos,importeCentimos:Math.round(minutos*c.precioCentimos/60),precioCentimos:c.precioCentimos};
 });
}
function comprobarRemoto(d,r,i){
 if(!r||r.completo!==true||r.usuario_id!==i.usuario_id||r.empresa_id!==i.empresa_id||r.fecha!==d.fecha||
 typeof r.colisionExterna!=="boolean"||![r.jornadas,r.fichajes,r.horasExtra].every(Array.isArray))return "ZX_LECTURA_INCOMPLETA";
 if(r.colisionExterna)return "ZX_OPERACION_COLISION";
 if([...r.jornadas,...r.fichajes,...r.horasExtra].some(x=>!x||x.usuario_id!==i.usuario_id))return "ZX_IDENTIDAD_CONFLICTO";
 if(r.jornadas.some(x=>x.fecha!==d.fecha)||r.horasExtra.some(x=>x.fecha!==d.fecha))return "ZX_LECTURA_INCOHERENTE";
 return null;
}
function coincide(d,esperadas,r){
 if(r.jornadas.length!==esperadas.length||r.fichajes.length!==esperadas.reduce((n,j)=>n+j.fichajes.length,0))return false;
 const ids=new Set(),idsF=new Set(),idsE=new Set();
 for(const e of esperadas){
  const js=r.jornadas.filter(j=>j.operacion_id===e.operacion_id);
  if(js.length!==1)return false;
  const j=js[0];
  if(!id(j.id)||ids.has(j.id)||j.estado!=="cerrada"||j.es_festivo!==d.festivo||!mismoInstante(j.entrada,e.entrada)||!mismoInstante(j.salida,e.salida)||
     j.segundos_objetivo!==e.objetivoSeg||j.segundos_trabajados!==e.trabajoSeg||j.segundos_descanso!==e.descansoSeg||j.segundos_comida!==e.comidaSeg||j.segundos_extra!==e.extraSeg||
     centimos(d.festivo?j.config_precio_extra_festiva:j.config_precio_extra)!==e.precioCentimos)return false;
  ids.add(j.id);
  const fs=r.fichajes.filter(f=>f.jornada_id===j.id);
  if(fs.length!==e.fichajes.length)return false;
  for(const f of e.fichajes){
   const hallados=fs.filter(x=>x.operacion_id===f.operacion_id);
   if(hallados.length!==1)return false;
   const h=hallados[0];
   if(!id(h.id)||idsF.has(h.id)||h.tipo!==f.tipo||!mismoInstante(h.created_at,f.created_at))return false;
   idsF.add(h.id);
  }
  const he=r.horasExtra.filter(x=>x.jornada_id===j.id);
  if(e.minutosExtra===0){if(he.length)return false;continue;}
  if(he.length!==1)return false;
  const h=he[0];
  if(!uuid.test(h.id||"")||idsE.has(h.id)||h.minutos!==e.minutosExtra||centimos(h.precio_hora)!==e.precioCentimos||
    centimos(h.importe)!==e.importeCentimos||h.tipo!==(d.festivo?"festivo":"normal")||!texto(h.estado))return false;
  idsE.add(h.id);
 }
 return idsE.size===r.horasExtra.length;
}
// El resultado solo contiene datos de la copia propia; no devuelve filas remotas,
// nombres, credenciales ni datos de terceros. Nunca modifica liquidaciones existentes.
export async function planImportacionLocal(textos,{identidad,inicio,ahora,condiciones,leerDia}={}){
 if(identidad?.verificado!==true||!uuid.test(identidad.usuario_id||"")||!texto(identidad.empresa_id)||
 typeof condiciones!=="function"||typeof leerDia!=="function")fallo("ZX_ACCESO_DENEGADO");
 const i=Object.freeze({usuario_id:identidad.usuario_id,empresa_id:identidad.empresa_id});
 const cache=new Map();
 const revision=prepararRevisionLocal(textos,{inicio,ahora,condiciones:f=>{
  const c=condiciones(f);const copia=c&&typeof c==="object"?{...c}:c;
  cache.set(f,copia);return copia;
 }});
 const dias=[];
 for(const d of revision.dias){
  let accion="revisar",motivos=[...d.motivos],jornadas=[];
  if(!motivos.length){
   jornadas=tramos(d,cache.get(d.fecha));
   // Mantener el redondeo por jornada usado por el sistema. Si difiere del
   // cálculo diario de la PWA no liquidar silenciosamente.
   if(jornadas.reduce((n,j)=>n+j.minutosExtra,0)!==d.minutosExtra||
     jornadas.reduce((n,j)=>n+j.importeCentimos,0)!==d.importeCentimos)motivos.push("ZX_REDONDEO_REVISAR");
  }
  if(!motivos.length){
   const ids=jornadas.flatMap(j=>[j.operacion_id,...j.fichajes.map(f=>f.operacion_id)]);
   const r=await leerDia({identidad:i,fecha:d.fecha,operaciones:ids});
   const error=comprobarRemoto(d,r,i);
   if(error)motivos.push(error);
   else if(!r.jornadas.length&&!r.fichajes.length&&!r.horasExtra.length)accion="preparar";
   else if(coincide(d,jornadas,r))accion="ya_registrada";
   else motivos.push("ZX_REGISTROS_EXISTENTES");
  }
  dias.push({fecha:d.fecha,festivo:d.festivo,accion,motivos,jornadas,trabajoSeg:d.trabajoSeg,minutosExtra:d.minutosExtra,importeCentimos:d.importeCentimos});
 }
 return congelar({soloRevision:true,usuario_id:i.usuario_id,empresa_id:i.empresa_id,dias});
}
