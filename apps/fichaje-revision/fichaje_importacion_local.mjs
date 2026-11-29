// V1001 - Revisión de copias de ZX Fichaje local V1001.
// Sin escrituras, acceso a archivos del dispositivo ni autorización remota.
// Una copia JSON no acredita la identidad del trabajador ni la autenticidad del reloj.
import {instanteFichaje,siguiente} from "./fichaje_offline_estado.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"});
const MAX=2*1024*1024;
function fallo(codigo){throw Object.assign(Error(codigo),{codigo});}
const exigir=(v,c)=>{if(!v)fallo(c)};
const objeto=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exacto=(x,ks)=>objeto(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
function instante(x){exigir(typeof x==="string"&&ISO.test(x),"ZX_FECHA_INVALIDA");return instanteFichaje(x);}
function dia(x){const p=Object.fromEntries(fmt.formatToParts(new Date(x)).map(y=>[y.type,y.value]));return p.year+"-"+p.month+"-"+p.day;}
function fecha(x){exigir(typeof x==="string"&&DATE.test(x),"ZX_FECHA_INVALIDA");instante(x+"T12:00:00.000Z");return x;}
function finSemana(x){return [0,6].includes(new Date(x+"T12:00:00.000Z").getUTCDay());}
function congelar(x){if(x&&typeof x==="object"){for(const v of Object.values(x))congelar(v);Object.freeze(x);}return x;}
export function validarCopiaLocal(texto,{inicio,ahora}={}){
 fecha(inicio);const tope=instante(ahora);
 exigir(typeof texto==="string"&&texto.length>0&&texto.length<=MAX,"ZX_ARCHIVO_INVALIDO");
 let d;try{d=JSON.parse(texto);}catch(_){fallo("ZX_ARCHIVO_INVALIDO");}
 exigir(exacto(d,["exportado_en","version","zona","origen","jornadas"])&&d.version===1&&d.zona==="Europe/Madrid"&&d.origen==="zx_fichaje_local_provisional"&&Array.isArray(d.jornadas)&&d.jornadas.length>0&&d.jornadas.length<=3660,"ZX_ARCHIVO_INVALIDO");
 const exportado=instante(d.exportado_en);
 exigir(exportado.micro<=tope.micro,"ZX_EXPORTACION_FUTURA");
 const ids=new Set(),clasificaciones=new Map(),salida=[];
 let anterior=null,abierta=false,total=0;
 for(const j of d.jornadas){
  exigir(exacto(j,["id","fecha","festivo","eventos"])&&UUID.test(j.id)&&!ids.has(j.id)&&typeof j.festivo==="boolean"&&Array.isArray(j.eventos)&&j.eventos.length>0&&!abierta,"ZX_JORNADA_INVALIDA");
  fecha(j.fecha);exigir(j.fecha>=inicio,"ZX_ANTES_DEL_INICIO");
  exigir(!finSemana(j.fecha)||j.festivo,"ZX_FESTIVO_INVALIDO");
  exigir(!clasificaciones.has(j.fecha)||clasificaciones.get(j.fecha)===j.festivo,"ZX_FESTIVO_CONFLICTO");
  clasificaciones.set(j.fecha,j.festivo);ids.add(j.id);
  let estado="fuera";const eventos=[];
  for(const [i,e] of j.eventos.entries()){
   exigir(++total<=20000&&exacto(e,["id","tipo","fecha"])&&UUID.test(e.id)&&!ids.has(e.id)&&(i===0||estado!=="fuera"),"ZX_MOVIMIENTO_INVALIDO");
   const t=instante(e.fecha);
   exigir(t.micro<=exportado.micro&&(anterior===null||t.micro>=anterior),"ZX_CRONOLOGIA_INVALIDA");
   if(i===0)exigir(e.tipo==="entrada"&&dia(e.fecha)===j.fecha,"ZX_ENTRADA_INVALIDA");
   estado=siguiente(estado,e.tipo);ids.add(e.id);anterior=t.micro;
   eventos.push({id:e.id,tipo:e.tipo,fecha:e.fecha});
  }
  abierta=estado!=="fuera";
  salida.push({id:j.id,fecha:j.fecha,festivo:j.festivo,eventos});
 }
 return congelar({exportado_en:d.exportado_en,version:1,zona:"Europe/Madrid",origen:"zx_fichaje_local_provisional",jornadas:salida});
}
const igual=(a,b)=>a.id===b.id&&a.tipo===b.tipo&&a.fecha===b.fecha;
// Las exportaciones son acumulativas. Una copia posterior debe extender a la anterior.
// No se unen historiales independientes de distintos dispositivos ni se corrigen por orden de llegada.
function prefijo(a,b){
 if(a.jornadas.length>b.jornadas.length)return false;
 for(const [i,j] of a.jornadas.entries()){
  const k=b.jornadas[i];
  if(j.id!==k.id||j.fecha!==k.fecha||j.festivo!==k.festivo||j.eventos.length>k.eventos.length)return false;
  if(!j.eventos.every((e,n)=>igual(e,k.eventos[n])))return false;
  if(j.eventos.length!==k.eventos.length&&i!==a.jornadas.length-1)return false;
 }
 return true;
}
export function reunirCopiasLocales(textos,opciones){
 exigir(Array.isArray(textos)&&textos.length>0&&textos.length<=30,"ZX_COPIAS_INVALIDAS");
 let mayor=null;
 for(const texto of textos){
  const c=validarCopiaLocal(texto,opciones);
  if(!mayor){mayor=c;continue;}
  if(prefijo(mayor,c)){if(!prefijo(c,mayor)||c.exportado_en>mayor.exportado_en)mayor=c;}
  else if(!prefijo(c,mayor))fallo("ZX_COPIAS_CONFLICTO");
 }
 return mayor;
}
// Revisión exclusivamente. El calendario y las tarifas se aportan desde condiciones
// laborales verificadas, no se aceptan como verdad los importes del archivo local.
export function prepararRevisionLocal(textos,{inicio,ahora,condiciones}={}){
 exigir(typeof condiciones==="function","ZX_CONDICIONES_NO_VERIFICADAS");
 const copia=reunirCopiasLocales(textos,{inicio,ahora}),hoy=dia(ahora);
 const dias=new Map();
 for(const j of copia.jornadas){
  if(!dias.has(j.fecha))dias.set(j.fecha,[]);
  dias.get(j.fecha).push(j);
 }
 const resultado=[];
 for(const [f,js] of dias){
  const motivos=[];const c=condiciones(f);
  const cval=exacto(c,["festivo","objetivoSeg","precioCentimos"])&&typeof c.festivo==="boolean"&&Number.isSafeInteger(c.objetivoSeg)&&c.objetivoSeg>=0&&c.objetivoSeg<=86400&&Number.isSafeInteger(c.precioCentimos)&&c.precioCentimos>=0&&c.precioCentimos<=1000000&&(!c.festivo||c.objetivoSeg===0);
  if(!cval)motivos.push("ZX_CONDICIONES_NO_VERIFICADAS");
  else if(c.festivo!==js[0].festivo)motivos.push("ZX_CALENDARIO_CONFLICTO");
  if(f===hoy)motivos.push("ZX_DIA_EN_CURSO");
  let trabajo=0,descanso=0,comida=0;
  const jornadas=[];
  for(const j of js){
   const ev=j.eventos,cerrada=ev.at(-1).tipo==="salida";
   if(!cerrada&&!motivos.includes("ZX_JORNADA_ABIERTA"))motivos.push("ZX_JORNADA_ABIERTA");
   if(ev.some(e=>dia(e.fecha)!==f)&&!motivos.includes("ZX_CAMBIO_DE_DIA"))motivos.push("ZX_CAMBIO_DE_DIA");
   let t=0,d=0,m=0;
   for(let i=1;i<ev.length;i++){
    const a=ev[i-1],b=ev[i],seg=Number((instante(b.fecha).micro-instante(a.fecha).micro)/1000000n);
    if(["entrada","fin_descanso","fin_comida"].includes(a.tipo))t+=seg;
    else if(a.tipo==="inicio_descanso")d+=seg;
    else if(a.tipo==="inicio_comida")m+=seg;
   }
   trabajo+=t;descanso+=d;comida+=m;
   jornadas.push({operacion_id:j.id,entrada:ev[0].fecha,salida:cerrada?ev.at(-1).fecha:null,trabajoSeg:t,descansoSeg:d,comidaSeg:m,fichajes:ev.map(e=>({operacion_id:e.id,jornada_operacion_id:j.id,tipo:e.tipo,created_at:e.fecha}))});
  }
  // Importe diario orientativo. No crea liquidaciones; la futura escritura tendrá
  // que comprobar las jornadas remotas y el cálculo de cada tramo.
  const minutosExtra=cval&&!motivos.length?Math.floor(Math.max(0,trabajo-c.objetivoSeg)/60):null;
  resultado.push({fecha:f,festivo:js[0].festivo,trabajoSeg:trabajo,descansoSeg:descanso,comidaSeg:comida,minutosExtra,importeCentimos:minutosExtra===null?null:Math.round(minutosExtra*c.precioCentimos/60),motivos,jornadas});
 }
 return congelar({version:1,soloRevision:true,exportado_en:copia.exportado_en,dias:resultado});
}
