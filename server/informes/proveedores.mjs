// Zentryx PRO - Proveedores de informes V1.
// Solo servidor. Credenciales y autorización del destinatario son obligatorias.
// No se registran secretos, cuerpos de respuesta ni documentos en los logs.
const MAX=5*1024*1024;
const email=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const telefono=/^\+[1-9]\d{7,14}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const filename=/^(normales|extras)_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.pdf$/;
const secreto=v=>typeof v==="string"&&v.length>=8&&v.length<=4096&&!/[\s\r\n]/.test(v);
function exigir(v,m){if(!v)throw Error(m);}
function validar(r,tipo){
  exigir(r&&typeof r.idempotencia==="string"&&uuid.test(r.idempotencia),"Identificador de envío no válido.");
  exigir(typeof r.nombre==="string"&&filename.test(r.nombre)&&r.nombre.startsWith(tipo+"_"),"Nombre de PDF no válido.");
  exigir(r.pdf instanceof Uint8Array&&r.pdf.byteLength>=8&&r.pdf.byteLength<=MAX,"PDF no válido.");
  exigir(Buffer.from(r.pdf).subarray(0,5).toString("ascii")==="%PDF-","PDF no válido.");
  exigir(typeof r.destinatario==="string"&&r.destinatario.length<=320&&(tipo==="normales"?email.test(r.destinatario):telefono.test(r.destinatario)),"Destinatario no válido.");
}
async function autorizado(fn,r,tipo){
  return await fn({tipo,destinatario:r.destinatario,idempotencia:r.idempotencia})===true;
}
const fallo=()=>({aceptado:false,rechazoDefinitivo:true});
const incierto=()=>({aceptado:false,rechazoDefinitivo:false});
function recibo(id){return typeof id==="string"&&id.length>0&&id.length<=500&&!/[\s\r\n]/.test(id);}
async function peticion(fetcher,url,init,timeout){
  // No seguir redirecciones que puedan revelar credenciales o archivos.
  const res=await fetcher(url,{...init,redirect:"error",signal:AbortSignal.timeout(timeout)});
  let datos=null;
  try{datos=await res.json();}catch(_){}
  return {ok:res.ok===true,status:res.status,datos};
}
function configComun(fetcher,autorizar,timeout){
  exigir(typeof fetcher==="function"&&typeof autorizar==="function"&&Number.isInteger(timeout)&&timeout>=1000&&timeout<=60000,"Proveedor sin configurar.");
}
// API oficial de Resend. Un UUID del archivo se usa como clave de idempotencia.
// No se reintenta automáticamente: la protección del proveedor tiene duración limitada.
export function crearCorreoResend({apiKey,remitente,autorizar,fetcher=globalThis.fetch,timeout=20000}){
  configComun(fetcher,autorizar,timeout);
  exigir(secreto(apiKey)&&typeof remitente==="string"&&remitente.length<=254&&email.test(remitente),"Correo sin configurar.");
  return Object.freeze({async enviar(r){
    validar(r,"normales");
    if(!await autorizado(autorizar,r,"normales"))return fallo();
    try{
      const payload={from:remitente,to:[r.destinatario],subject:"Parte semanal de horas normales",text:"Se adjunta el parte semanal de horas normales.",attachments:[{filename:r.nombre,content:Buffer.from(r.pdf).toString("base64")}],tags:[{name:"informe_id",value:r.idempotencia}]};
      const res=await peticion(fetcher,"https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":"zentryx/"+r.idempotencia},body:JSON.stringify(payload)},timeout);
      if(res.ok&&recibo(res.datos?.id)&&!res.datos?.error)return {aceptado:true,comprobante:res.datos.id};
      // Solo rechazos explícitos y no ambiguos se clasifican como definitivos.
      if([400,401,403,404,413,422].includes(res.status)&&res.datos&&typeof res.datos==="object")return fallo();
      return incierto();
    }catch(_){return incierto();}
  }});
}
// WhatsApp Cloud API: plantilla aprobada con encabezado DOCUMENT y cuerpo fijo.
// El PDF se carga por ID; nunca se publica un enlace al documento.
// La autorización debe comprobarse antes de cada envío y contemplar el consentimiento.
export function crearWhatsAppMeta({token,version,telefonoId,plantilla,idioma,autorizar,fetcher=globalThis.fetch,timeout=30000}){
  configComun(fetcher,autorizar,timeout);
  exigir(secreto(token)&&typeof version==="string"&&/^v\d{1,3}\.0$/.test(version)&&typeof telefonoId==="string"&&/^\d{5,30}$/.test(telefonoId)&&typeof plantilla==="string"&&/^[a-z0-9_]{1,128}$/.test(plantilla)&&typeof idioma==="string"&&/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(idioma),"WhatsApp sin configurar.");
  const base="https://graph.facebook.com/"+version+"/"+telefonoId;
  const cab={Authorization:"Bearer "+token};
  return Object.freeze({async enviar(r){
    validar(r,"extras");
    if(!await autorizado(autorizar,r,"extras"))return fallo();
    // Una carga de archivo no es un mensaje. Si falla, no se intenta enviar.
    let media;
    try{
      const form=new FormData();
      form.set("messaging_product","whatsapp");
      form.set("type","application/pdf");
      form.set("file",new Blob([Buffer.from(r.pdf)],{type:"application/pdf"}),r.nombre);
      const carga=await peticion(fetcher,base+"/media",{method:"POST",headers:cab,body:form},timeout);
      if(!carga.ok||carga.datos?.error||typeof carga.datos?.id!=="string"||!/^\d{1,50}$/.test(carga.datos.id))return fallo();
      media=carga.datos.id;
    }catch(_){return fallo();}
    // Revalidar autorización después de cargar y antes de contactar al destinatario.
    if(!await autorizado(autorizar,r,"extras"))return fallo();
    try{
      const payload={messaging_product:"whatsapp",recipient_type:"individual",to:r.destinatario.slice(1),type:"template",
        template:{name:plantilla,language:{code:idioma},components:[{type:"header",parameters:[{type:"document",document:{id:media,filename:r.nombre}}]}]}};
      const res=await peticion(fetcher,base+"/messages",{method:"POST",headers:{...cab,"Content-Type":"application/json"},body:JSON.stringify(payload)},timeout);
      const id=res.datos?.messages?.[0]?.id;
      if(res.ok&&!res.datos?.error&&recibo(id)&&id.startsWith("wamid."))return {aceptado:true,comprobante:id};
      if([400,401,403,404,413,422].includes(res.status)&&res.datos?.error)return fallo();
      return incierto();
    }catch(_){return incierto();}
  }});
}
