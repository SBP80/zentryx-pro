// ZX Fichaje local V1001. Registro personal provisional; sin comunicación con el servidor.
import {siguiente,instanteFichaje} from "./estado.mjs";
export const VERSION="1001",ZONA="Europe/Madrid";
export const tipos={entrada:"Entrada",inicio_descanso:"Inicio descanso",fin_descanso:"Fin descanso",inicio_comida:"Inicio comida",fin_comida:"Fin comida",salida:"Salida"};
export const acciones={fuera:["entrada"],dentro:["inicio_descanso","inicio_comida","salida"],descanso:["fin_descanso"],comida:["fin_comida"]};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=m=>{throw Error(m)};
const fechaFmt=new Intl.DateTimeFormat("en-CA",{timeZone:ZONA,year:"numeric",month:"2-digit",day:"2-digit"});
export function fechaLocal(t){
 const p=Object.fromEntries(fechaFmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
export function finSemana(f){const d=new Date(f+"T12:00:00Z").getUTCDay();return d===0||d===6;}
export function estadoInicial(){return {version:1,zona:ZONA,origen:"zx_fichaje_local_provisional",jornadas:[]};}
export function revisar(d){
 if(!d||d.version!==1||d.zona!==ZONA||d.origen!=="zx_fichaje_local_provisional"||!Array.isArray(d.jornadas))fail("Archivo local no reconocido. No se sobrescribirá.");
 const ids=new Set();let anterior=null,abierta=null;
 for(const j of d.jornadas){
  if(abierta||!uuid.test(j?.id)||ids.has(j.id)||typeof j.festivo!=="boolean"||!Array.isArray(j.eventos)||!j.eventos.length)fail("Historial local incoherente.");
  ids.add(j.id);let estado="fuera";
  if(j.fecha!==fechaLocal(j.eventos[0]?.fecha)||finSemana(j.fecha)&&!j.festivo)fail("Día de jornada no válido.");
  for(const [n,e] of j.eventos.entries()){
   if(!uuid.test(e?.id)||ids.has(e.id)||(n>0&&estado==="fuera"))fail("Movimiento duplicado o jornada cerrada.");
   const t=instanteFichaje(e.fecha).micro;
   if(anterior!==null&&t<anterior)fail("Hora anterior al movimiento previo.");
   estado=siguiente(estado,e.tipo);ids.add(e.id);anterior=t;
  }
  if(j.eventos[0].tipo!=="entrada")fail("Falta entrada.");
  if(estado!=="fuera")abierta={j,estado};
 }
 return {abierta,estado:abierta?.estado||"fuera",ultimo:anterior};
}
export function registrar(d,{tipo,fecha,id,festivo=false,jornadaId}){
 const actual=revisar(d),t=instanteFichaje(fecha).micro;
 if(actual.ultimo!==null&&t<actual.ultimo)fail("Comprueba la fecha y hora del iPhone.");
 siguiente(actual.estado,tipo);
 const copia=JSON.parse(JSON.stringify(d));
 if(tipo==="entrada"){
  const dia=fechaLocal(fecha),prev=copia.jornadas.find(x=>x.fecha===dia);
  if(prev&&prev.festivo!==(finSemana(dia)||festivo))fail("La clasificación de este día ya está fijada.");
  copia.jornadas.push({id:jornadaId,fecha:dia,festivo:finSemana(dia)||festivo,eventos:[]});
 }
 copia.jornadas.at(-1).eventos.push({id,tipo,fecha});
 revisar(copia);return copia;
}
export function resumen(d,fecha,ahora){
 revisar(d);
 const js=d.jornadas.filter(j=>j.fecha===fecha);
 let trabajo=0,descanso=0,comida=0,revision=false,abierta=false;
 for(const j of js){
  if(j.festivo!==js[0].festivo)revision=true;
  const ev=j.eventos;
  for(let n=0;n<ev.length;n++){
   const e=ev[n],fin=ev[n+1]?.fecha||(e.tipo!=="salida"?ahora:null);
   if(!fin)continue;
   if(fechaLocal(fin)!==fecha)revision=true;
   const delta=instanteFichaje(fin).micro-instanteFichaje(e.fecha).micro;
   if(delta<0n){revision=true;continue;}
   const s=Number(delta/1000000n);
   if(["entrada","fin_descanso","fin_comida"].includes(e.tipo))trabajo+=s;
   else if(e.tipo==="inicio_descanso")descanso+=s;
   else if(e.tipo==="inicio_comida")comida+=s;
  }
  if(ev.at(-1).tipo!=="salida")abierta=true;
 }
 const festivo=js[0]?.festivo??finSemana(fecha),objetivo=festivo?0:28800;
 const extra=Math.max(0,trabajo-objetivo),minutosExtra=Math.floor(extra/60),tarifa=festivo?20:15;
 return {trabajo,descanso,comida,extra,minutosExtra,tarifa,importe:Math.round(minutosExtra*tarifa*100/60)/100,revision,abierta,festivo};
}
