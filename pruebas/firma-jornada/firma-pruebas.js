// ZX Firma de jornada Pruebas V1008. Entorno aislado, sin firma definitiva ni envíos.
(function(){
"use strict";
const ZX_VERSION="1008",url="https://vgjojudvojnhmnmmlhnz.supabase.co",semana="2026-11-30";
const diasFirma=new Set([semana,"2026-12-01","2026-12-02"]);let fecha=semana;
const e=id=>document.getElementById(id);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let sesion=null,contexto=null,revision=0,ocupado=false,pendiente=null,candidatas=[];
const canvas=e("lienzo"),ctx=canvas.getContext("2d");
if(!ctx)throw Error("Dibujo no disponible.");
let trazo=null,longitud=0,controladorCotejo=null;
function limpiarRevision(){candidatas=[];e("confirmarCopia").hidden=true;e("confirmarCopia").disabled=true;}
function estado(s){e("estado").textContent=s;}
function vigente(){return !!(sesion&&Date.now()<sesion.vence);}
function botones(){e("diaFirma").disabled=ocupado||!!pendiente||!vigente();e("guardar").disabled=ocupado||!vigente()||!contexto||(!pendiente&&longitud<15);e("borrar").disabled=ocupado||!!pendiente;}
function limpiarLienzo(){ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle="#172e48";ctx.lineWidth=7;ctx.lineCap="round";ctx.lineJoin="round";longitud=0;trazo=null;botones();}
function cerrar(){fecha=semana;e("diaFirma").value=semana;revision++;sesion=null;contexto=null;pendiente=null;ocupado=false;e("clave").value="";e("jornada").hidden=true;e("acceso").hidden=false;e("captura").hidden=true;e("totales").replaceChildren();e("eventos").replaceChildren();limpiarRevision();e("salir").disabled=false;e("copia").value="";e("copia").disabled=false;e("revisar").disabled=false;e("resultadosCopia").replaceChildren();e("revisionCopias").open=false;e("estadoCotejo").replaceChildren();e("conservarCotejo").disabled=false;controladorCotejo=null;limpiarLienzo();}
function key(){const v=window.ZX_FIRMA_PRUEBAS_CONFIG?.clavePublica;if(typeof v!=="string"||!v.startsWith("sb_publishable_"))throw Error("Conexión no configurada.");return v;}
async function rpc(nombre,body){
 if(!vigente()||!["zx_firma_contexto_v2","zx_firma_estado_v2","zx_firma_guardar_v2","zx_parte_semanal_v2","zx_horas_extra_semanal_v2","zx_cotejo_jornada_pruebas_v1"].includes(nombre))throw Error("Vuelve a iniciar sesión.");
 const m=revision,token=sesion.token;
 const r=await fetch(url+"/rest/v1/rpc/"+nombre,{method:"POST",headers:{apikey:key(),Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
 if(m!==revision||!vigente()||sesion.token!==token)throw Error("La sesión ha cambiado.");
 if(!r.ok)throw Error(r.status===401||r.status===403?"Sesión o permiso no válido.":"No se pudo completar la operación. Revisa antes de repetir.");
 const datos=await r.json();if(m!==revision||!vigente()||sesion.token!==token)throw Error("La sesión ha cambiado.");return datos;
}
function tiempo(s){if(!Number.isInteger(s)||s<0)throw Error("Tiempo no válido.");return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(n=>String(n).padStart(2,"0")).join(":");}
function validar(c){
 if(c?.version!==2||c.fecha!==fecha||!Array.isArray(c.jornadas)||c.jornadas.length!==1||!Array.isArray(c.fichajes)||c.fichajes.length!==2)throw Error("Jornada de prueba no disponible.");
 const j=c.jornadas[0];
 if(j.estado!=="cerrada"||c.fichajes[0].tipo!=="entrada"||c.fichajes[1].tipo!=="salida"||c.fichajes.some(f=>f.jornada_id!==j.id||!Number.isFinite(Date.parse(f.created_at))))throw Error("Jornada incompleta.");
 for(const n of ["segundos_trabajados","segundos_objetivo","segundos_extra"])tiempo(j[n]);
 return c;
}
function pintar(c){
 const j=c.jornadas[0],grid=e("totales");grid.replaceChildren();
 for(const [label,n] of [["Trabajado",j.segundos_trabajados],["Objetivo",j.segundos_objetivo],["Horas extra",j.segundos_extra]]){
  const card=document.createElement("div"),s=document.createElement("span"),b=document.createElement("b");card.className="metric";s.textContent=label+" (h:min:s)";b.textContent=tiempo(n);card.append(s,b);grid.append(card);
 }
 e("eventos").textContent=c.fichajes.map(f=>(f.tipo==="entrada"?"Entrada: ":"Salida: ")+new Date(f.created_at).toLocaleTimeString("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit"})).join(" · ");
}
function mostrarFirma(s){
 if(s?.fecha!==fecha||!["sin_firma","vigente","revisar"].includes(s.estado))throw Error("Estado de firma no válido.");
 if(s.estado!=="sin_firma"&&(!uuid.test(String(s.id||""))||!Number.isFinite(Date.parse(s.firmada_en))))throw Error("Confirmación no válida.");
 const ok=s.estado==="vigente";
 e("estadoFirma").textContent=ok?"Marca de prueba guardada y comprobada":s.estado==="revisar"?"Los datos han cambiado. Revisa y dibuja otra X.":"Sin marca de prueba guardada";
 e("estadoFirma").className=ok?"notice ok":"notice";e("captura").hidden=ok;botones();
}
async function entrar(correo,clave){
 const m=++revision,r=await fetch(url+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:key(),"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({email:correo,password:clave}),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
 if(!r.ok)throw Error("Comprueba tu cuenta de Pruebas.");
 const s=await r.json();if(m!==revision)return;
 if(!uuid.test(String(s.user?.id||""))||s.user.is_anonymous!==false||s.user.role!=="authenticated"||typeof s.access_token!=="string"||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s.access_token)||!Number.isFinite(s.expires_in)||s.expires_in<=0)throw Error("Cuenta no autorizada.");
 sesion={token:s.access_token,propietario:s.user.id,vence:Date.now()+s.expires_in*1000};
 await cargarJornada(fecha);
 if(m!==revision)return;
 e("acceso").hidden=true;e("jornada").hidden=false;estado("");void cotejarLocal();
}
async function cargarJornada(dia){
 if(!diasFirma.has(dia)||ocupado||pendiente||!vigente())throw Error("No se puede cambiar de jornada.");
 const m=revision;
 ocupado=true;fecha=dia;e("diaFirma").value=dia;contexto=null;e("captura").hidden=true;e("totales").replaceChildren();e("eventos").replaceChildren();e("estadoFirma").className="notice";e("estadoFirma").textContent="Consultando jornada...";limpiarLienzo();
 try{
  const c=validar(await rpc("zx_firma_contexto_v2",{p_fecha:dia}));
  const f=await rpc("zx_firma_estado_v2",{p_fecha:dia});
  if(m!==revision||fecha!==dia||!vigente())throw Error("La sesión ha cambiado.");
  contexto=c;pintar(c);mostrarFirma(f);
 }catch(err){
  if(m===revision){contexto=null;e("captura").hidden=true;e("estadoFirma").textContent="Jornada no disponible. Selecciona otra fecha.";}
  throw err;
 }finally{if(m===revision){ocupado=false;botones();}}
}
e("diaFirma").addEventListener("change",async()=>{
 const dia=e("diaFirma").value;
 if(ocupado||pendiente||!vigente()){e("diaFirma").value=fecha;return;}
 const m=revision;
 try{await cargarJornada(dia);if(m===revision)estado("");}catch(err){if(m===revision)estado(err?.message||"No se pudo consultar la jornada.");}
});
function punto(ev){const b=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(canvas.width,(ev.clientX-b.left)*canvas.width/b.width)),y:Math.max(0,Math.min(canvas.height,(ev.clientY-b.top)*canvas.height/b.height))};}
canvas.addEventListener("pointerdown",ev=>{if(ocupado||pendiente||trazo||!vigente()||!contexto||e("captura").hidden)return;ev.preventDefault();canvas.setPointerCapture(ev.pointerId);trazo={...punto(ev),id:ev.pointerId};});
canvas.addEventListener("pointermove",ev=>{if(!trazo||trazo.id!==ev.pointerId||ocupado||pendiente)return;ev.preventDefault();const p=punto(ev);ctx.beginPath();ctx.moveTo(trazo.x,trazo.y);ctx.lineTo(p.x,p.y);ctx.stroke();longitud+=Math.hypot(p.x-trazo.x,p.y-trazo.y);trazo={...p,id:ev.pointerId};botones();});
for(const tipo of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(tipo,ev=>{if(trazo?.id===ev.pointerId)trazo=null;});
e("borrar").addEventListener("click",()=>{if(!ocupado&&!pendiente)limpiarLienzo();});
e("guardar").addEventListener("click",async()=>{
 if(ocupado||!vigente()||!contexto||(!pendiente&&longitud<15))return;
 const m=revision;ocupado=true;botones();estado("Guardando marca de prueba...");
 try{
  if(!pendiente){const png=canvas.toDataURL("image/png");if(png.length>350000)throw Error("Dibujo demasiado grande.");pendiente={p_fecha:fecha,p_firma_png:png,p_contexto:contexto,p_solicitud:crypto.randomUUID()};}
  const r=await rpc("zx_firma_guardar_v2",pendiente);
  if(r?.estado!=="vigente"||r.fecha!==fecha||!uuid.test(String(r.id||"")))throw Error("Guardado no confirmado.");
  const f=await rpc("zx_firma_estado_v2",{p_fecha:fecha});
  if(f?.id!==r.id||f.estado!=="vigente")throw Error("Estado pendiente de comprobar.");
  pendiente=null;mostrarFirma(f);estado("Guardado confirmado por el servidor. Prueba completada.");
 }catch(err){if(m===revision)estado((err?.message||"Resultado pendiente.")+" Si reintentas, se usará la misma solicitud.");}
 finally{if(m===revision){ocupado=false;botones();}}
});
e("login").addEventListener("submit",async ev=>{ev.preventDefault();e("entrar").disabled=true;estado("Comprobando acceso...");const correo=e("correo").value.trim(),clave=e("clave").value;e("clave").value="";try{await entrar(correo,clave);}catch(err){cerrar();estado(err?.message||"No se pudo entrar.");}finally{e("entrar").disabled=false;}});

e("parte").addEventListener("click",async()=>{
 if(!vigente()||ocupado)return;
 const ventana=window.open("about:blank","_blank");
 if(!ventana){estado("Permite abrir la ventana del PDF.");return;}
 ventana.opener=null;
 const m=revision;ocupado=true;e("parte").disabled=true;botones();estado("Preparando borrador semanal...");
 let enlace=null;
 try{
  const modelo=await rpc("zx_parte_semanal_v2",{p_desde:semana});
  if(modelo?.desde!==semana)throw Error("Periodo no válido.");
  const blob=await window.ZX_PARTE_SEMANAL_PRUEBAS.crear(modelo);
  if(m!==revision||!vigente())throw Error("La sesión ha cambiado.");
  enlace=URL.createObjectURL(blob);ventana.location.replace(enlace);
  const conservar=enlace;setTimeout(()=>URL.revokeObjectURL(conservar),600000);
  estado("Borrador semanal preparado. Envío bloqueado.");
 }catch(err){if(enlace)URL.revokeObjectURL(enlace);ventana.close();estado(err?.message||"No se pudo abrir el PDF.");}
 finally{ocupado=false;e("parte").disabled=false;botones();}
});
e("extras").addEventListener("click",async()=>{
 if(!vigente()||ocupado)return;
 const ventana=window.open("about:blank","_blank");
 if(!ventana){estado("Permite abrir la ventana del PDF.");return;}
 ventana.opener=null;
 const m=revision;ocupado=true;e("extras").disabled=true;botones();estado("Preparando borrador semanal...");
 let enlace=null;
 try{
  const modelo=await rpc("zx_horas_extra_semanal_v2",{p_desde:"2026-11-27"});
  if(modelo?.desde!=="2026-11-27")throw Error("Periodo no válido.");
  const blob=await window.ZX_EXTRAS_PDF_PRUEBAS.crear(modelo);
  if(m!==revision||!vigente())throw Error("La sesión ha cambiado.");
  enlace=URL.createObjectURL(blob);ventana.location.replace(enlace);
  const conservar=enlace;setTimeout(()=>URL.revokeObjectURL(conservar),600000);
  estado("Borrador semanal preparado. Envío bloqueado.");
 }catch(err){if(enlace)URL.revokeObjectURL(enlace);ventana.close();estado(err?.message||"No se pudo abrir el PDF.");}
 finally{ocupado=false;e("extras").disabled=false;botones();}
});

e("revisar").addEventListener("click",async()=>{
 if(!vigente()||ocupado)return;
 const archivo=e("copia").files?.[0];
 if(!archivo||archivo.size<1||archivo.size>262144){estado("Selecciona una copia JSON de hasta 256 KB.");return;}
 const m=revision,token=sesion.token;
 limpiarRevision();ocupado=true;e("revisar").disabled=true;e("copia").disabled=true;botones();e("resultadosCopia").replaceChildren();estado("Comprobando copia...");
 try{
  const c=JSON.parse(await archivo.text());
  const dias=window.ZX_REVISION_COPIAS.separar(c);
  let correctas=0;
  for(const copia of dias){
   if(m!==revision||!vigente()||sesion.token!==token)throw Error("La sesión ha cambiado.");
   const fecha=copia.jornadas[0].fecha;
   const r=await fetch("/api/fichaje/recuperacion-v1001",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({accion:"revisar",copia}),cache:"no-store",credentials:"same-origin",redirect:"error",referrerPolicy:"no-referrer"});
   if(m!==revision||!vigente()||sesion.token!==token)throw Error("La sesión ha cambiado.");
   const respuesta=await r.json();const v=window.ZX_REVISION_COPIAS.interpretar(respuesta,fecha);
   if(m!==revision||!vigente()||sesion.token!==token)throw Error("La sesión ha cambiado.");
   const p=document.createElement("p");p.textContent=fecha.split("-").reverse().join("/")+" · "+v.texto;e("resultadosCopia").append(p);
   if(v.correcto){correctas++;const plan=window.ZX_REVISION_COPIAS.preparar(respuesta,copia);if(plan)candidatas.push({plan,p});}
   if(r.status===401||r.status===403||r.status>=500)throw Error("Revisión detenida. No se ha guardado ningún registro.");
  }
  if(candidatas.length){e("confirmarCopia").hidden=false;e("confirmarCopia").disabled=false;e("confirmarCopia").textContent="Guardar "+candidatas.length+" jornada(s) verificadas en Pruebas";}
  estado(correctas+" de "+dias.length+" jornadas aptas para revisión. Ninguna guardada.");
 }catch(err){if(m===revision){limpiarRevision();estado(err?.message||"No se pudo revisar la copia.");}}
 finally{if(m===revision){ocupado=false;e("revisar").disabled=false;e("copia").disabled=false;botones();}}
});

e("copia").addEventListener("change",()=>{limpiarRevision();e("resultadosCopia").replaceChildren();});
e("confirmarCopia").addEventListener("click",async()=>{
 if(!vigente()||ocupado||!candidatas.length)return;
 const m=revision,token=sesion.token,lote=candidatas.slice();
 limpiarRevision();ocupado=true;e("revisar").disabled=true;e("copia").disabled=true;e("salir").disabled=true;botones();
 let guardadas=0;estado("Guardando únicamente las jornadas revisadas en Pruebas...");
 try{
  for(const item of lote){
   if(m!==revision||!vigente()||sesion.token!==token)throw Error("Sesión modificada. Revisa antes de repetir.");
   const {esperado,...body}=item.plan;
   const r=await fetch("/api/fichaje/recuperacion-confirmar-v1001",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"same-origin",redirect:"error",referrerPolicy:"no-referrer"});
   const data=await r.json();
   if(m!==revision||!vigente()||sesion.token!==token)throw Error("Sesión modificada. Revisa antes de repetir.");
   if(!r.ok)throw Error("Guardado no confirmado. Comprueba las jornadas antes de repetir.");
   window.ZX_REVISION_COPIAS.confirmar(data,item.plan);guardadas++;
   item.p.textContent=item.p.textContent.replace("Revisión correcta","Guardada en Pruebas").replace(" · Sin guardar."," · Guardado confirmado.");
   item.p.style.color="#185a2d";
  }
  estado(guardadas+" de "+lote.length+" jornadas guardadas y confirmadas en Pruebas. Ningún documento enviado.");
 }catch(err){if(m===revision)estado(guardadas+" guardada(s) confirmada(s). "+(err?.message||"Resultado pendiente. Revisa las jornadas antes de repetir."));}
 finally{if(m===revision){ocupado=false;e("revisar").disabled=false;e("copia").disabled=false;e("salir").disabled=false;botones();}}
});

function sesionCotejo(){return vigente()?{propietario:sesion.propietario,generacion:String(revision),entorno:"pruebas"}:null;}
function pintarCotejo(r,err){
 const box=e("estadoCotejo");box.replaceChildren();
 const titulo=document.createElement("p");
 if(err){titulo.textContent=err;box.append(titulo);return;}
 const filas=r?.resultados||[];
 titulo.textContent=filas.length?filas.filter(f=>f.estado==="coincide").length+" de "+filas.length+" jornadas coinciden con el servidor. Copias locales conservadas.":"No hay copias guardadas para cotejar en este navegador.";
 box.append(titulo);
 const textos={coincide:"Coincidencia exacta",sin_registro:"Pendiente de importación",revisar:"Revisar diferencias",sin_conexion:"Sin conexión · conservada",pendiente_cotejo:"Cotejo pendiente"};
 for(const f of filas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha))){
  const p=document.createElement("p");p.textContent=f.fecha.split("-").reverse().join("/")+" · "+(textos[f.estado]||"Pendiente");if(f.estado==="coincide")p.style.color="#185a2d";box.append(p);
 }
}
async function cotejarLocal(archivo){
 if(!vigente())return;
 const m=revision;
 try{
  if(!controladorCotejo){
   const mod=await import("./src/core/fichaje_cotejo_controlador_pruebas.mjs?v=1001");
   if(m!==revision||!vigente())return;
   if(!controladorCotejo)controladorCotejo=mod.crearControlador({indexedDB:window.indexedDB,sesion:sesionCotejo,rpc,online:()=>navigator.onLine!==false,separar:window.ZX_REVISION_COPIAS.separar,mostrar:pintarCotejo});
  }
  await controladorCotejo.ejecutar(archivo);
 }catch{if(m===revision&&vigente())pintarCotejo(null,"Cotejo no disponible. Conserva el JSON original.");}
}
e("conservarCotejo").addEventListener("click",async()=>{
 if(!vigente()||ocupado)return;
 const archivo=e("copia").files?.[0];
 if(!archivo){pintarCotejo(null,"Selecciona primero la copia JSON.");return;}
 const m=revision;e("conservarCotejo").disabled=true;
 try{await cotejarLocal(archivo);}finally{if(m===revision)e("conservarCotejo").disabled=false;}
});
window.addEventListener("online",()=>{void cotejarLocal();});
window.addEventListener("offline",()=>{if(vigente())pintarCotejo(null,"Sin conexión. Las copias locales se conservan.");});
e("salir").addEventListener("click",()=>{cerrar();estado("Sesión local cerrada.");});
window.addEventListener("pagehide",ev=>{if(!ev.persisted)cerrar();});
cerrar();
})();
