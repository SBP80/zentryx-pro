import {VERSION,ZONA,tipos,acciones,fechaLocal,finSemana,estadoInicial,revisar,registrar,resumen} from "./motor.mjs";
const $=id=>document.getElementById(id),KEY="zx_fichaje_local_real_v1",LOCK="zx_fichaje_local_real_v1";
const fmt=new Intl.DateTimeFormat("es-ES",{timeZone:ZONA,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const diaFmt=new Intl.DateTimeFormat("es-ES",{timeZone:ZONA,weekday:"long",day:"numeric",month:"long"});
const dinero=new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"});
const dur=s=>String(Math.floor(s/3600)).padStart(2,"0")+":"+String(Math.floor(s/60)%60).padStart(2,"0");
const nombres={fuera:"Fuera de jornada",dentro:"Trabajando",descanso:"Descanso",comida:"Comida"};
let ocupado=false,disponible=false,ultimoDia="",ultimaVista="";
function leer(){const raw=localStorage.getItem(KEY);const d=raw===null?estadoInicial():JSON.parse(raw);revisar(d);return d;}
function guardar(d){revisar(d);const raw=JSON.stringify(d);localStorage.setItem(KEY,raw);if(localStorage.getItem(KEY)!==raw)throw Error("No se pudo confirmar el guardado local.");}
function aviso(m){$("aviso").textContent=m;}
function elemento(tag,txt,clase){const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(clase)el.className=clase;return el;}
function mostrar(){
 const ahora=new Date().toISOString();
 try{
  const d=leer(),r=revisar(d),dia=fechaLocal(ahora),f=r.abierta?.j.fecha||dia,tot=resumen(d,f,ahora);
  $("hora").textContent=fmt.format(new Date(ahora)).slice(0,5);$("dia").textContent=diaFmt.format(new Date(f+"T12:00:00Z"));
  $("estado").textContent=nombres[r.estado];$("trabajo").textContent=dur(tot.trabajo);$("extra").textContent=dur(tot.extra);$("importe").textContent=tot.revision?"Revisar":dinero.format(tot.importe);
  const previo=d.jornadas.find(j=>j.fecha===dia);$("festivo-label").hidden=r.estado!=="fuera"||finSemana(dia)||!!previo;
  if(ultimoDia!==dia){$("festivo").checked=false;ultimoDia=dia;}
  const firma=JSON.stringify([r.estado,ocupado,disponible,d.jornadas.length,d.jornadas.at(-1)?.eventos.length]);
  if(firma!==ultimaVista){
   ultimaVista=firma;$("acciones").replaceChildren();
   for(const tipo of acciones[r.estado]){const b=elemento("button",tipos[tipo]);b.type="button";b.dataset.tipo=tipo;b.disabled=ocupado||!disponible;b.addEventListener("click",()=>marcar(tipo));$("acciones").append(b);}
   const hist=$("historial");hist.replaceChildren();
   const fechas=[...new Set(d.jornadas.map(j=>j.fecha))].reverse();
   if(!fechas.length)hist.append(elemento("p","Aún no hay registros.","note"));
   for(const fecha of fechas){
    const t=resumen(d,fecha,ahora),det=elemento("details",undefined,"dia"),cab=elemento("summary");
    cab.append(elemento("span",fecha.split("-").reverse().join("/")),elemento("span",t.abierta?"Abierta":t.revision?"Revisar":dur(t.trabajo)+" · "+dinero.format(t.importe)));det.append(cab);
    for(const j of d.jornadas.filter(j=>j.fecha===fecha))for(const e of j.eventos){const fila=elemento("div",undefined,"mov");fila.append(elemento("span",tipos[e.tipo]),elemento("span",fmt.format(new Date(e.fecha))));det.append(fila);}
    hist.append(det);
   }
   $("exportar").disabled=d.jornadas.length===0||ocupado;
  }
 }catch(e){$("estado").textContent="Registro bloqueado";$("acciones").replaceChildren();aviso(e.message+" Conserva los archivos existentes.");}
}
async function marcar(tipo){
 if(ocupado||!disponible)return;
 ocupado=true;mostrar();
 try{
  if(!navigator.locks?.request)throw Error("Este navegador no permite un guardado exclusivo. Utiliza Safari actualizado.");
  await navigator.locks.request(LOCK,{mode:"exclusive"},()=>{
   const d=leer(),r=revisar(d),fecha=new Date().toISOString();
   if(!acciones[r.estado].includes(tipo))throw Error("El estado ha cambiado en otra ventana.");
   const dia=fechaLocal(fecha),prev=d.jornadas.find(j=>j.fecha===dia);
   const nuevo=registrar(d,{tipo,fecha,id:crypto.randomUUID(),jornadaId:crypto.randomUUID(),festivo:prev?.festivo??$("festivo").checked});
   guardar(nuevo);aviso(tipos[tipo]+" guardada a las "+fmt.format(new Date(fecha))+". "+(tipo==="salida"?"Guarda ahora una copia.":""));
  });
 }catch(e){aviso(e.message);}
 finally{ocupado=false;ultimaVista="";mostrar();}
}
async function exportar(){
 try{
  const d=leer();if(!d.jornadas.length)return;
  const nombre="ZX-fichaje-"+fechaLocal(new Date().toISOString())+".json";
  const archivo=new File([JSON.stringify({exportado_en:new Date().toISOString(),...d},null,2)],nombre,{type:"application/json"});
  if(navigator.share&&navigator.canShare?.({files:[archivo]})){
   try{await navigator.share({files:[archivo],title:"Copia de fichajes ZX"});aviso("Comprueba que has guardado la copia en Archivos.");return;}catch(e){if(e.name==="AbortError")return;}
  }
  const u=URL.createObjectURL(archivo),a=elemento("a");a.href=u;a.download=nombre;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);aviso("Comprueba la copia en Archivos.");
 }catch(e){aviso("No se pudo preparar la copia: "+e.message);}
}
$("exportar").addEventListener("click",exportar);
window.addEventListener("storage",()=>{ultimaVista="";mostrar();});document.addEventListener("visibilitychange",()=>{if(!document.hidden){ultimaVista="";mostrar();}});
(async()=>{
 try{
  const k=KEY+":comprobacion";localStorage.setItem(k,"1");if(localStorage.getItem(k)!=="1")throw Error("Almacenamiento no disponible.");localStorage.removeItem(k);
  leer();
  if(!crypto.randomUUID||!navigator.locks?.request)throw Error("Se necesita Safari actualizado.");
  disponible=true;
 }catch(e){aviso(e.message);}
 try{
  if(!navigator.serviceWorker)throw Error("No disponible");
  await navigator.serviceWorker.register("./sw.js",{scope:"./"});
  const reg=await navigator.serviceWorker.ready;
  if(reg.active)$("offline").textContent="Archivos preparados sin conexión. Compruébalo antes de usar.";
 }catch(e){$("offline").textContent="Sin conexión todavía no comprobada.";}
 mostrar();
})();mostrar();setInterval(mostrar,1000);