// ZX Fichaje: reconstrucción de comprobación previa V1001.
// Sin acceso a BD, sin credenciales, sin escritura. Solo copias V1 de un día.
import {createHash} from "node:crypto";
const sha=s=>createHash("sha256").update(s,"utf8").digest("hex");
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const dia=/^\d{4}-\d{2}-\d{2}$/;
const fechaLocal=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
function exigir(v,c){if(!v)throw Object.assign(Error(c),{codigo:c});}
function claves(o,n){return o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===n.slice().sort().join(",");}
function instante(v){return typeof v==="string"&&iso.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
export function comprobarCopiaDia(copia,condicion,fechaActual){
 exigir(claves(copia,["exportado_en","version","zona","origen","jornadas"])&&copia.version===1&&copia.zona==="Europe/Madrid"&&copia.origen==="zx_fichaje_local_provisional"&&instante(copia.exportado_en),"COPIA_INVALIDA");
 exigir(Array.isArray(copia.jornadas)&&copia.jornadas.length===1,"UN_DIA_REQUERIDO");
 const j=copia.jornadas[0];
 exigir(claves(j,["id","fecha","festivo","eventos"])&&uuid.test(j.id)&&dia.test(j.fecha)&&j.festivo===false,"JORNADA_INVALIDA");
 exigir(dia.test(fechaActual)&&j.fecha<fechaActual,"DIA_NO_CERRADO");
 exigir(Array.isArray(j.eventos)&&j.eventos.length===2,"SOLO_ENTRADA_SALIDA");
 const [a,b]=j.eventos;
 exigir([a,b].every(e=>claves(e,["id","tipo","fecha"])&&uuid.test(e.id)&&instante(e.fecha))&&a.tipo==="entrada"&&b.tipo==="salida"&&new Set([j.id,a.id,b.id]).size===3,"EVENTOS_INVALIDOS");
 exigir(Date.parse(b.fecha)>Date.parse(a.fecha)&&Date.parse(copia.exportado_en)>=Date.parse(b.fecha)&&[a,b].every(e=>fechaLocal(e.fecha)===j.fecha),"HORARIO_INVALIDO");
 const canon={version:1,zona:copia.zona,origen:copia.origen,fecha:j.fecha,jornadas:[{id:j.id,fecha:j.fecha,festivo:false,eventos:[a,b].map(e=>({id:e.id,tipo:e.tipo,fecha:e.fecha}))}]};
 const huella=sha(JSON.stringify(canon)),s=condicion?.snapshot;
 exigir(condicion?.fecha===j.fecha&&condicion.verificado===true&&condicion.sin_ausencias===true&&condicion.festivo===false&&condicion.huella_dia===huella&&Number.isInteger(condicion.revision)&&condicion.revision>0,"CONDICIONES_NO_VERIFICADAS");
 exigir(s?.config_es_dia_laborable===true&&Number.isInteger(s.config_minutos_dia)&&s.config_minutos_dia>0&&s.config_minutos_dia<=1440&&typeof s.config_precio_extra==="number"&&Number.isFinite(s.config_precio_extra)&&s.config_precio_extra>=0,"CONFIG_INVALIDA");
 // Esta fase no admite jornada con horario nocturno: no se inventa una tarifa.
 const hora=t=>Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));
 exigir(hora(a.fecha)>=6&&hora(b.fecha)<22,"TRAMO_NOCTURNO_PENDIENTE");
 const segundos=Math.floor((Date.parse(b.fecha)-Date.parse(a.fecha))/1000),objetivo=s.config_minutos_dia*60,extra=Math.max(0,segundos-objetivo),minutos=Math.floor(extra/60);
 const centHora=Math.round(s.config_precio_extra*100);
 exigir(Number.isSafeInteger(centHora)&&Math.abs(s.config_precio_extra*100-centHora)<1e-7,"TARIFA_INVALIDA");
 return Object.freeze({fecha:j.fecha,huella,revision:condicion.revision,segundos_trabajados:segundos,segundos_objetivo:objetivo,segundos_extra:extra,minutos_extra:minutos,importe_centimos:Math.round(minutos*centHora/60),escritura_permitida:false});
}
