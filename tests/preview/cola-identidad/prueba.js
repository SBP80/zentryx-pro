// V1001. Prueba aislada del código REAL del backend V3131.
// No utiliza fetch, Supabase, cookies ni credenciales. Nunca borra colas previas.
(function(){
"use strict";
const $=id=>document.getElementById(id),tabla="zx_prueba_identidad_v3131",marca="zx-cola-identidad-v1001";
const Q="zentryx_backend_queue",R="zx_prueba_identidad_resultado_v1001";
const b=window.ZENTRYX_BACKEND;
const estado={id:"trabajador-a",empresa_id:"empresa-ficticia",session_id:"sesion-a",valida:true};
const llamadas=[],respuestas=[],pasos=[];
window.ZENTRYX_sessionValid=()=>estado.valida;
window.ZENTRYX_readSession=()=>({...estado});
window.ZENTRYX.usuarioActual=()=>({...estado,usuario:estado.id});
window.sb={from(t){
 if(t!==tabla)throw Error("Tabla ajena a la prueba");
 return {insert(data){llamadas.push({id:data[0].id,actor:estado.id});return new Promise(ok=>respuestas.push(ok));}};
}};
function exigir(ok,detalle){if(!ok)throw Error(detalle);pasos.push(detalle);const li=document.createElement("li");li.textContent="✓ "+detalle;$("resultados").appendChild(li);}
function mostrar(tipo,titulo,detalle){document.documentElement.dataset.estado=tipo;$("estado").textContent=titulo;$("detalle").textContent=detalle;}
function contadores(lista){$("confirmados").textContent=String(lista.filter(x=>x.status==="synced").length);$("pendientes").textContent=String(lista.filter(x=>x.status==="pending").length);}
function lista(){return b.queue.getStrict();}
function propia(id){return lista().find(x=>x.data?.id===id);}
function cambiar(id,sesion){estado.id=id;estado.session_id=sesion;}
function agregar(id){return b.queue.add({table:tabla,action:"insert",data:{id,prueba:marca}});}
function esFixture(l){return l.length===4&&l.every(x=>x.table===tabla&&x.data?.prueba===marca)&&new Set(l.map(x=>x.data.id)).size===4&&["a1","a2","b1","historico"].every(id=>l.some(x=>x.data.id===id));}
function resultadoValido(l){return esFixture(l)&&l.filter(x=>x.status==="synced").length===3&&l.find(x=>x.data.id==="historico")?.status==="pending"&&l.find(x=>x.data.id==="historico")?.user_id==="";}
try{
 const previo=lista();
 if(previo.length&&resultadoValido(previo)&&localStorage.getItem(R)==="ok"){
  contadores(previo);mostrar("correcto","Prueba completada","La comprobación anterior sigue guardada en este dispositivo.");$("probar").disabled=true;
 }else if(previo.length){mostrar("fallo","Datos previos conservados","No se modifica una cola existente. Esta prueba solo puede comenzar con una cola vacía.");$("probar").disabled=true;}
}catch(_){mostrar("fallo","Almacenamiento no disponible","No se puede confirmar el estado de la cola.");$("probar").disabled=true;}
$("probar").addEventListener("click",async()=>{
 const boton=$("probar");boton.disabled=true;mostrar("","Comprobando…","Usando solo registros ficticios.");
 try{
  exigir(b.version==="3131","Versión correcta del backend");
  if(lista().length)throw Error("Ya existen registros locales");
  if(!navigator.onLine)throw Error("Activa la conexión del teléfono para simular los envíos");
  agregar("a1");agregar("a2");
  cambiar("trabajador-b","sesion-b");agregar("b1");
  const historico={...propia("a1"),id:"historico-v1001",user_id:"",user:"",data:{id:"historico",prueba:marca}};
  localStorage.setItem(Q,JSON.stringify([...lista(),historico]));
  contadores(lista());
  const envioB=b.sync();exigir(llamadas.length===1&&llamadas[0].id==="b1","B solo envía su propio registro");respuestas.shift()({error:null});
  const rb=await envioB;
  exigir(rb.synced===1&&rb.blocked_identity===3&&propia("a1").status==="pending"&&propia("a2").status==="pending","Los registros de A permanecen intactos");
  cambiar("trabajador-a","sesion-a2");
  const envioA=b.sync();if(llamadas.length!==2||llamadas[1].id!=="a1")throw Error("No se inició el envío esperado");
  cambiar("trabajador-b","sesion-b2");respuestas.shift()({error:null});
  const ra=await envioA;
  exigir(ra.session_changed===true&&ra.synced===1&&llamadas.length===2&&propia("a2").status==="pending","Cambiar de sesión detiene el envío restante");
  estado.valida=false;const sin=await b.sync();
  exigir(sin.session_required===true&&llamadas.length===2,"Sin sesión válida no hay envíos");
  estado.valida=true;cambiar("trabajador-a","sesion-a3");
  const recuperacion=b.sync();if(llamadas.length!==3||llamadas[2].id!=="a2")throw Error("No se recuperó la operación esperada");respuestas.shift()({error:null});
  const fin=await recuperacion;
  exigir(fin.synced===1&&propia("a2").status==="synced","A recupera su operación al volver");
  exigir(resultadoValido(lista())&&llamadas.every(x=>x.id==="b1"?x.actor==="trabajador-b":x.actor==="trabajador-a"),"Registro histórico sin dueño conservado; sin duplicados");
  contadores(lista());localStorage.setItem(R,"ok");if(localStorage.getItem(R)!=="ok")throw Error("Resultado no conservado");
  mostrar("correcto","Prueba completada","Tres registros confirmados y uno histórico protegido, sin pérdida de datos.");
 }catch(e){try{contadores(lista());}catch(_){}mostrar("fallo","Prueba no completada",String(e.message||"Error de prueba")); }
});
})();
