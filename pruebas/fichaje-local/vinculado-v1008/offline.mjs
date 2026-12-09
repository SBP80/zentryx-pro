// ZX Fichaje V1008. Solo confirmar apertura offline con la caché completa.
const aviso=document.getElementById("offline");
let lista=false,revision=0;
function pintar(){
 if(!lista){aviso.textContent="Apertura sin conexión todavía no confirmada.";return;}
 if(navigator.onLine){aviso.textContent="Interfaz preparada para abrir sin conexión.";return;}
 const emisor=window.ZX_FICHAJE_PRUEBAS_CONFIG?.claveEmisorSPKI;
 aviso.textContent=emisor?"Interfaz sin conexión. Puedes identificarte con un permiso local vigente.":"Interfaz sin conexión. Conéctate a Internet para fichar en esta prueba.";
}
function version(c){return c?.scriptURL.endsWith("/sw.js?v=1008");}
function consultar(c,reparar){
 return new Promise((resolve,reject)=>{
  const canal=new MessageChannel(),timer=setTimeout(()=>{canal.port1.close();reject(Error("ZX_CACHE_SIN_RESPUESTA"));},15000);
  canal.port1.onmessage=e=>{clearTimeout(timer);canal.port1.close();resolve(e.data);};
  try{c.postMessage({tipo:"ZX_COMPROBAR_CACHE",reparar},[canal.port2]);}catch(e){clearTimeout(timer);canal.port1.close();reject(e);}
 });
}
async function verificar(){
 const g=++revision;lista=false;pintar();
 try{
  const c=navigator.serviceWorker?.controller;
  if(!version(c))return;
  const r=await consultar(c,navigator.onLine===true);
  if(g!==revision||navigator.serviceWorker.controller!==c)return;
  lista=r?.version==="1008"&&r.lista===true&&Array.isArray(r.recursos)&&r.recursos.length===26&&new Set(r.recursos).size===26&&r.recursos.every(x=>typeof x==="string"&&new URL(x).origin===location.origin);
 }catch{}finally{if(g===revision)pintar();}
}
window.addEventListener("online",verificar);window.addEventListener("offline",verificar);
navigator.serviceWorker?.addEventListener("controllerchange",verificar);
(async()=>{
 try{
  if(!navigator.serviceWorker)return;
  if(navigator.onLine)await navigator.serviceWorker.register("./sw.js?v=1008",{scope:"./",updateViaCache:"none"});
  if(version(navigator.serviceWorker.controller))await verificar();
 }catch{await verificar();}
})();
