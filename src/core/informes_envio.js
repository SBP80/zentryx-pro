// ZENTRYX PRO - CLIENTE COMÚN DE ENVÍOS V1001
// El servidor autentica, resuelve el destinatario, valida y archiva.
// No incluye credenciales ni implementa un proveedor de producción.
(function(){
"use strict";
const tipos=Object.freeze({normales:"Correo electrónico",extras:"WhatsApp"});
function sesion(){try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}");}catch(_){return {};}}
function identidad(){const u=sesion();return JSON.stringify([String(u.id||""),String(u.empresa_id||"")]);}
function fecha(v){
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error("Fecha no válida.");
  const d=new Date(v+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw Error("Fecha no válida.");
  return d;
}
function periodo(tipo,desde,hasta){
  if(!Object.hasOwn(tipos,tipo))throw Error("Tipo de informe no válido.");
  const d=fecha(desde),h=fecha(hasta);
  if(d.getUTCDay()!==(tipo==="normales"?1:5)||(h-d)/86400000!==(tipo==="normales"?4:6))throw Error("Periodo no válido.");
}
function transporte(){
  const p=window.ZX_ENVIO_INFORMES_TRANSPORTE;
  return p&&typeof p.preparar==="function"&&typeof p.confirmar==="function"?p:null;
}
function valido(r,base){
  return !!r&&typeof r.id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.id)&&
    r.tipo===base.tipo&&r.desde===base.desde&&r.hasta===base.hasta&&r.sha256===base.sha256&&
    typeof r.destinatario==="string"&&r.destinatario.length<=320&&
    (r.tipo==="normales"?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.destinatario):/^\+[1-9]\d{7,14}$/.test(r.destinatario));
}
function confirmado(r,simulacion){
  return r.estado===(simulacion?"simulado":"enviado")&&typeof r.comprobante==="string"&&r.comprobante.trim()&&
    typeof r.enviado_en==="string"&&Number.isFinite(Date.parse(r.enviado_en));
}
async function preparar(tipo,modelo,archivo){
  const p=transporte();if(!p)return null;
  const u=sesion(),marca=identidad(),simulacion=p.simulacion===true;
  if(!u.id||!u.empresa_id)throw Error("Necesitas una sesión válida.");
  // El PDF ordinario todavía es un borrador con firmas locales. No enviarlo realmente.
  if(tipo==="normales"&&!simulacion)throw Error("El parte ordinario todavía no está habilitado para envíos reales.");
  periodo(tipo,modelo?.desde,modelo?.hasta);
  if(tipo==="extras"&&(!Array.isArray(modelo.avisos)||modelo.avisos.length||modelo.filas?.some(f=>f.estado==="Día futuro")))throw Error("La semana está incompleta o pendiente de revisar.");
  if(!(archivo instanceof Blob)||archivo.type!=="application/pdf"||archivo.size<8||archivo.size>5*1024*1024||await archivo.slice(0,5).text()!=="%PDF-")throw Error("PDF no válido.");
  const base={tipo,desde:modelo.desde,hasta:modelo.hasta,sha256:await window.ZX_ARCHIVO_INFORMES.hash(archivo)};
  if(identidad()!==marca||transporte()!==p)throw Error("La sesión ha cambiado.");
  const r=await p.preparar({...base,pdf:archivo});
  if(identidad()!==marca||transporte()!==p)throw Error("La sesión ha cambiado.");
  if(!valido(r,base))throw Error("El servidor no ha confirmado el documento preparado.");
  const reserva=Object.freeze({id:r.id,...base,destinatario:r.destinatario});
  let ocupado=false,terminado=r.estado!=="preparado";
  const mensaje=terminado?(confirmado(r,simulacion)?"Este informe ya figura en el archivo.":"Existe un envío pendiente de comprobar. No lo repitas."):"";
  async function enviar(){
    if(ocupado||terminado)throw Error("No repitas la confirmación. Consulta el archivo.");
    if(identidad()!==marca||transporte()!==p)throw Error("La sesión ha cambiado.");
    ocupado=true;
    try{
      const res=await p.confirmar({id:reserva.id,sha256:reserva.sha256});
      terminado=true;
      if(identidad()!==marca||transporte()!==p)throw Error("La sesión ha cambiado. Consulta el archivo.");
      if(!valido(res,reserva)||res.id!==reserva.id||res.destinatario!==reserva.destinatario||!confirmado(res,simulacion))throw Error("Envío no confirmado. Consulta el estado antes de repetir.");
      return {ok:true,simulacion,comprobante:res.comprobante};
    }catch(e){terminado=true;throw Error(e?.message||"Envío pendiente de comprobar. No lo repitas.");}
    finally{ocupado=false;}
  }
  return Object.freeze({destinatario:reserva.destinatario,canal:tipos[tipo],simulacion,mensaje,get bloqueado(){return terminado||ocupado;},enviar});
}
window.ZX_ENVIO_INFORMES=Object.freeze({preparar,disponible:()=>!!transporte()});
})();
