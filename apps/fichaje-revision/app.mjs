// ZX Fichaje Revisión V1001. Procesamiento local, sin almacenamiento ni red.
import {reunirCopiasLocales,prepararRevisionLocal} from "./fichaje_importacion_local.mjs?v=1001";
const $=id=>document.getElementById(id);
let actual=null,secuencia=0;
const fechaLocal=iso=>new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",weekday:"short",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(iso+"T12:00:00Z"));
const hora=iso=>new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date(iso));
const dur=s=>{const n=Math.floor(s/60);return Math.floor(n/60)+" h "+String(n%60).padStart(2,"0")+" min";};
const euros=c=>new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(c/100);
const nombres={entrada:"Entrada",salida:"Salida",inicio_descanso:"Inicio descanso",fin_descanso:"Fin descanso",inicio_comida:"Inicio comida",fin_comida:"Fin comida"};
const motivos={ZX_DIA_EN_CURSO:"Día en curso",ZX_JORNADA_ABIERTA:"Jornada abierta: solo tramos registrados",ZX_CAMBIO_DE_DIA:"Cruce de medianoche: revisar",ZX_CONDICIONES_NO_VERIFICADAS:"Condiciones sin comprobar",ZX_CALENDARIO_CONFLICTO:"Calendario contradictorio"};
function el(tag,cl,txt){const e=document.createElement(tag);if(cl)e.className=cl;if(txt!==undefined)e.textContent=txt;return e;}
function aviso(t,error=false){$("aviso").textContent=t;$("aviso").className=error?"error":"";}
function cerrar(){secuencia++;actual=null;$("resultado").hidden=true;$("dias").replaceChildren();$("archivos").value="";aviso("Puedes abrir varias copias del mismo dispositivo.");}
function render(){
 if(!actual)return;
 const {copias,inicio,ahora,demo}=actual;
 const nums=["objetivo","normal","festivo"].map(id=>$(id).valueAsNumber);
 if(nums.some((x,i)=>!Number.isFinite(x)||x<0||x>(i?10000:24))){aviso("Revisa las condiciones de cálculo.",true);$("resultado").hidden=true;return;}
 const copia=reunirCopiasLocales(copias,{inicio,ahora});
 const flags=new Map(copia.jornadas.map(j=>[j.fecha,j.festivo]));
 const [h,n,f]=nums;
 const r=prepararRevisionLocal(copias,{inicio,ahora,condiciones:fecha=>({festivo:flags.get(fecha),objetivoSeg:flags.get(fecha)?0:Math.round(h*3600),precioCentimos:Math.round((flags.get(fecha)?f:n)*100)})});
 const dias=r.dias;
 $("titulo").textContent=demo?"Demostración ficticia":"Resumen de tu copia";
 $("origen").textContent=(demo?"Datos ficticios · ":"Archivo leído en este dispositivo · ")+copias.length+" copia(s).";
 const sum=(k)=>dias.reduce((a,d)=>a+(d[k]??0),0);
 const pendientes=dias.filter(d=>d.minutosExtra===null).length;
 $("trabajo").textContent=dur(sum("trabajoSeg"));
 $("extra").textContent=dias.length===pendientes?"—":dur(sum("minutosExtra")*60);
 $("importe").textContent=dias.length===pendientes?"—":euros(sum("importeCentimos"));
 $("cantidad").textContent=dias.length+" / "+dias.reduce((a,d)=>a+d.jornadas.length,0);
 const frag=document.createDocumentFragment();
 if(pendientes)frag.append(el("p","notice",pendientes+" día(s) no incluidos en la estimación de extras."));
 for(const d of [...dias].reverse()){
  const det=el("details","day"),sumario=el("summary"),left=el("span","daytitle");
  left.append(el("span","",fechaLocal(d.fecha)),el("small","",d.jornadas.length+" jornada(s) · "+(d.festivo?"Festivo":"Normal")));
  sumario.append(left,el("span","daytime",dur(d.trabajoSeg)));det.append(sumario);
  const meta=el("div","daymeta");meta.append(el("span","good",d.minutosExtra===null?"Extra por revisar":"Extra: "+dur(d.minutosExtra*60)+" · "+euros(d.importeCentimos)),el("span","","Pausas: "+dur(d.descansoSeg+d.comidaSeg)));det.append(meta);
  if(d.motivos.length)det.append(el("p","notice",d.motivos.map(x=>motivos[x]||"Revisión necesaria").join(" · ")));
  for(const [i,j] of d.jornadas.entries()){const box=el("div","detail");box.append(el("strong","","Jornada "+(i+1)+" · "+dur(j.trabajoSeg)));for(const e of j.fichajes){const row=el("div","event");row.append(el("span","",nombres[e.tipo]||e.tipo),el("time","",hora(e.created_at)));box.append(row);}det.append(box);}
  frag.append(det);
 }
 $("dias").replaceChildren(frag);$("resultado").hidden=false;
 aviso(demo?"Demostración: ningún fichaje real se ha creado.":"Copia válida en estructura. Identidad, calendario y horas pendientes de verificación.");
}
function demo(){
 const u=n=>"90000000-0000-4000-8000-"+String(n).padStart(12,"0");
 const j=(n,fecha,festivo,ev)=>({id:u(n),fecha,festivo,eventos:ev.map(([tipo,h],i)=>({id:u(n+i+1),tipo,fecha:fecha+"T"+h+":00.000Z"}))});
 const c={exportado_en:"2026-11-29T12:00:00.000Z",version:1,zona:"Europe/Madrid",origen:"zx_fichaje_local_provisional",jornadas:[j(10,"2026-11-26",false,[["entrada","07:00"],["inicio_comida","13:00"],["fin_comida","14:00"],["salida","17:00"]]),j(20,"2026-11-27",false,[["entrada","07:00"],["salida","11:00"]]),j(30,"2026-11-27",false,[["entrada","12:00"],["salida","17:00"]]),j(40,"2026-11-28",true,[["entrada","08:00"],["salida","10:00"]])]};
 secuencia++;actual={copias:[JSON.stringify(c)],inicio:"2026-11-26",ahora:"2026-11-30T12:00:00.000Z",demo:true};render();
}
$("demo").addEventListener("click",demo);
$("limpiar").addEventListener("click",cerrar);
for(const id of ["objetivo","normal","festivo"])$(id).addEventListener("change",()=>{try{render()}catch(_){aviso("No se pudo calcular. Revisa las condiciones.",true);}});
$("archivos").addEventListener("change",async e=>{
 const archivos=Array.from(e.target.files||[]);if(!archivos.length)return;
 const turno=++secuencia;actual=null;$("resultado").hidden=true;$("dias").replaceChildren();
 try{if(archivos.length>30||archivos.some(f=>f.size>2*1024*1024)||archivos.reduce((n,f)=>n+f.size,0)>8*1024*1024)throw Error("Límite de archivos superado");
 const copias=await Promise.all(archivos.map(f=>f.text()));if(turno!==secuencia)return;
 actual={copias,inicio:"2026-11-30",ahora:new Date().toISOString(),demo:false};render();
 }catch(e){if(turno!==secuencia)return;actual=null;$("resultado").hidden=true;aviso(e.codigo==="ZX_COPIAS_CONFLICTO"?"Las copias contienen historiales distintos o contradictorios. No se han combinado.":"No se pudo revisar la copia. Comprueba que sea un JSON original de ZX Fichaje, desde el 30/11/2026, sin fechas futuras.",true);}
 finally{if(turno===secuencia)$("archivos").value="";}
});