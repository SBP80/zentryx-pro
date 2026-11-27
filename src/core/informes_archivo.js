// ZENTRYX PRO - ARCHIVO DE INFORMES V1001
// Acceso de solo lectura al archivo de PDFs originales.
// El transporte de producción debe comprobar la sesión y los permisos en servidor.
// La demostración se habilita expresamente y no utiliza datos personales reales.
(function(){
"use strict";
const tipos=Object.freeze({normales:"Horas normales",extras:"Horas extra"});
function fechaValida(v){
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+"T00:00:00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function validarFiltro(desde,hasta){
  if((desde&&!fechaValida(desde))||(hasta&&!fechaValida(hasta))||(desde&&hasta&&desde>hasta))throw Error("Comprueba las fechas de búsqueda.");
}
function filtrar(registros,uid,tipo,desde="",hasta="",simulacion=false){
  if(!uid||!Object.hasOwn(tipos,tipo))throw Error("Archivo no válido.");
  validarFiltro(desde,hasta);
  if(!Array.isArray(registros))throw Error("Respuesta de archivo no válida.");
  return registros.filter(r=>r&&String(r.usuario_id)===String(uid)&&r.tipo===tipo&&
    typeof r.id==="string"&&r.id&&fechaValida(r.desde)&&fechaValida(r.hasta)&&r.desde<=r.hasta&&
    typeof r.enviado_en==="string"&&Number.isFinite(Date.parse(r.enviado_en))&&
    typeof r.comprobante==="string"&&r.comprobante&&
    typeof r.sha256==="string"&&/^[a-f0-9]{64}$/.test(r.sha256)&&
    (simulacion?r.estado==="simulado":r.estado==="enviado")&&
    (!desde||r.hasta>=desde)&&(!hasta||r.desde<=hasta))
    .sort((a,b)=>b.enviado_en.localeCompare(a.enviado_en)||b.id.localeCompare(a.id));
}
async function hash(blob){
  if(!globalThis.crypto?.subtle)throw Error("No se puede comprobar el PDF en este navegador.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
}
function sesion(){
  try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}");}catch(_){return {};}
}
function transporte(){
  const p=window.ZX_ARCHIVO_INFORMES_TRANSPORTE;
  if(!p||typeof p.listar!=="function"||typeof p.obtener!=="function")throw Error("El archivo definitivo todavía no está conectado.");
  return p;
}
async function listar(tipo,desde="",hasta=""){
  validarFiltro(desde,hasta);
  if(!Object.hasOwn(tipos,tipo))throw Error("Tipo de informe no válido.");
  const p=transporte(),uid=String(sesion().id||"");
  if(!uid)throw Error("Necesitas una sesión válida.");
  const registros=await p.listar({tipo,desde,hasta});
  if(String(sesion().id||"")!==uid)throw Error("La sesión ha cambiado.");
  return filtrar(registros,uid,tipo,desde,hasta,p.simulacion===true);
}
async function obtener(reg){
  const p=transporte(),uid=String(sesion().id||"");
  if(filtrar([reg],uid,reg?.tipo,"","",p.simulacion===true).length!==1)throw Error("Informe no disponible.");
  const blob=await p.obtener({id:reg.id,tipo:reg.tipo});
  if(!(blob instanceof Blob)||blob.type!=="application/pdf"||blob.size<8)throw Error("No se ha recibido un PDF válido.");
  if(await blob.slice(0,5).text()!=="%PDF-")throw Error("El archivo no es un PDF.");
  if(await hash(blob)!==reg.sha256)throw Error("El PDF no coincide con el documento archivado.");
  if(String(sesion().id||"")!==uid)throw Error("La sesión ha cambiado.");
  return blob;
}
window.ZX_ARCHIVO_INFORMES=Object.freeze({tipos,filtrar,validarFiltro,hash,listar,obtener,esPrueba:()=>window.ZX_ARCHIVO_INFORMES_TRANSPORTE?.simulacion===true});
})();
