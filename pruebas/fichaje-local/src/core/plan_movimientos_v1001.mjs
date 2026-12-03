// ZX plan de movimientos V1001. Candidato de Pruebas: no transmite ni modifica datos.
// El origen de la cuenta y la cobertura del servidor deben verificarse en el transporte.
// Las copias históricas V1001 no están asociadas a ninguna cuenta por sí mismas.
import {revisar,estadoInicial} from "../../original-v1001/motor.mjs";
import {siguiente,instanteFichaje} from "../../original-v1001/estado.mjs";
export const ZX_VERSION="1001";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const valido=v=>typeof v==="string"&&uuid.test(v);
const error=c=>Object.assign(Error(c),{codigo:c});
const claves=(v,k)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===k.slice().sort().join(",");
function historial(jornadas){
 const d={...estadoInicial(),jornadas};
 if(!Array.isArray(jornadas)||jornadas.length>366)throw error("ZX_HISTORIAL_INVALIDO");
 for(const j of jornadas){
  if(!claves(j,["id","fecha","festivo","eventos"])||!valido(j.id)||!Array.isArray(j.eventos)||j.eventos.length>100)throw error("ZX_HISTORIAL_INVALIDO");
  for(const e of j.eventos)if(!claves(e,["id","tipo","fecha"])||!valido(e.id))throw error("ZX_HISTORIAL_INVALIDO");
 }
 revisar(d);
 return d;
}
function iguales(a,b){return a.id===b.id&&a.tipo===b.tipo&&instanteFichaje(a.fecha).micro===instanteFichaje(b.fecha).micro;}
function estado(j){let e="fuera";for(const v of j.eventos)e=siguiente(e,v.tipo);return e;}
function salida(filas,bloqueo,siguienteMovimiento=null){
 return {version:ZX_VERSION,filas,bloqueo,siguiente:siguienteMovimiento,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false};
}
export function planificar({local,servidor,cuenta,vinculaciones=[]}){
 if(cuenta?.entorno!=="pruebas"||!valido(cuenta.propietario)||typeof cuenta.empresa_id!=="string"||!cuenta.empresa_id||!valido(cuenta.usuario_id))throw error("ZX_CUENTA_INVALIDA");
 revisar(local);const l=historial(local.jornadas);
 if(servidor?.version!==1||servidor.propietario!==cuenta.propietario||servidor.usuario_id!==cuenta.usuario_id||servidor.empresa_id!==cuenta.empresa_id||servidor.entorno!=="pruebas"||servidor.cobertura_completa!==true||servidor.otras_jornadas_abiertas!==false)return salida([],"ZX_LECTURA_NO_VERIFICADA");
 const s=historial(servidor.jornadas);
 // Las vinculaciones identifican movimientos capturados tras iniciar sesión.
 // No prueban por sí solas su autorización para escritura en el servidor.
 if(!Array.isArray(vinculaciones))throw error("ZX_VINCULACION_INVALIDA");
 const v=new Map();
 for(const x of vinculaciones){
  if(!claves(x,["operacion_id","jornada_id","propietario","usuario_id","empresa_id","tipo","fecha"])||!valido(x.operacion_id)||!valido(x.jornada_id)||v.has(x.operacion_id))throw error("ZX_VINCULACION_INVALIDA");
  instanteFichaje(x.fecha);v.set(x.operacion_id,x);
 }
 const filas=[];let conflicto=false,noVinculado=false,primero=null;
 // Un historial remoto divergente no se sobreescribe. El prefijo confirmado debe
 // coincidir en orden de jornada y movimiento; admite varias jornadas en una fecha.
 if(s.jornadas.length>l.jornadas.length)conflicto=true;
 for(let i=0;i<l.jornadas.length;i++){
  const j=l.jornadas[i],r=s.jornadas[i];
  const baseOk=!r||(r.id===j.id&&r.fecha===j.fecha&&r.festivo===j.festivo&&r.eventos.length<=j.eventos.length);
  if(!baseOk)conflicto=true;
  const rem=r?.eventos||[];
  if(baseOk&&rem.some((e,k)=>!iguales(e,j.eventos[k])))conflicto=true;
  // No puede existir una jornada posterior en servidor si una anterior es incompleta.
  if(r&&i<s.jornadas.length-1&&rem.length!==j.eventos.length)conflicto=true;
  let st="fuera";
  for(let k=0;k<j.eventos.length;k++){
   const e=j.eventos[k],prev=st;st=siguiente(st,e.tipo);
   const item={jornada_id:j.id,operacion_id:e.id,tipo:e.tipo,fecha:e.fecha,fecha_jornada:j.fecha,estado_anterior:prev,estado_posterior:st};
   if(baseOk&&rem[k]&&iguales(rem[k],e)){filas.push({...item,estado:"confirmado"});continue;}
   if(rem[k]||!baseOk){filas.push({...item,estado:"conflicto"});continue;}
   const b=v.get(e.id),vinculado=b?.propietario===cuenta.propietario&&b.usuario_id===cuenta.usuario_id&&b.empresa_id===cuenta.empresa_id&&b.jornada_id===j.id&&b.tipo===e.tipo&&instanteFichaje(b.fecha).micro===instanteFichaje(e.fecha).micro;
   if(!vinculado)noVinculado=true;
   filas.push({...item,estado:vinculado?"pendiente":"sin_vincular"});
   if(!primero&&vinculado)primero={...item,festivo_declarado:j.festivo,estado_jornada_local:estado(j)};
  }
 }
 if(conflicto)return salida(filas,"ZX_HISTORIAL_DIVERGENTE");
 if(noVinculado)return salida(filas,"ZX_HISTORICO_SIN_VINCULAR");
 return salida(filas,null,primero);
}
