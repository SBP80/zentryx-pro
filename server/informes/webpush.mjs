// Zentryx PRO - Emisor Web Push V4. Exclusivamente servidor.
// Recibe la biblioteca web-push (generateRequestDetails) desde el entorno de ejecución.
// No utiliza destinos externos al registro privado ni reintenta envíos automáticamente.
import {createHash,createECDH,timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
import {validarEndpoint,validarSuscripcion} from "./dispositivos.mjs";
import {intentoAviso} from "./avisos.mjs";
const tipos=new Set(["entrada","inicio_comida","fin_comida","salida","normales","extras"]);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const esUUID=v=>typeof v==="string"&&uuid.test(v);
const id=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
function exigir(v,m){if(!v)throw Error(m);}
function validarClaves(pub,priv){
 exigir(typeof priv==="string"&&/^[A-Za-z0-9_-]{43}$/.test(priv)&&typeof pub==="string"&&/^[A-Za-z0-9_-]{87}$/.test(pub),"Claves Web Push no válidas.");
 const a=Buffer.from(priv,"base64url"),b=Buffer.from(pub,"base64url");
 exigir(a.length===32&&b.length===65&&a.toString("base64url")===priv&&b.toString("base64url")===pub,"Claves Web Push no válidas.");
 const ec=createECDH("prime256v1");
 try{ec.setPrivateKey(a);}catch(_){throw Error("Clave privada Web Push no válida.");}
 exigir(timingSafeEqual(ec.getPublicKey(),b),"Las claves Web Push no coinciden.");
}
// Los avisos de vehículos requieren una autorización específica, además del piloto.
function validarTransferencia(a){
 exigir(a&&a.tipo==="vehiculo_transferido"&&id(a.empresa_id)&&esUUID(a.usuario_id)&&
  esUUID(a.operacion_id)&&a.operacion_id===a.operacion_id.toLowerCase()&&a.intento===1&&
  typeof a.fecha==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(a.fecha),"Transferencia no válida.");
 const f=new Date(a.fecha+"T12:00:00Z");
 exigir(Number.isFinite(f.getTime())&&f.toISOString().slice(0,10)===a.fecha,"Fecha de aviso no válida.");
 exigir(a.clave===JSON.stringify([a.empresa_id,a.usuario_id,"vehiculo_transferido",a.operacion_id]),"Clave de transferencia no válida.");
}
function validarAviso(a){
 exigir(a&&id(a.empresa_id)&&esUUID(a.usuario_id)&&tipos.has(a.tipo)&&typeof a.fecha==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(a.fecha),"Aviso no válido.");
 const f=new Date(a.fecha+"T12:00:00Z");
 exigir(Number.isFinite(f.getTime())&&f.toISOString().slice(0,10)===a.fecha,"Fecha de aviso no válida.");
 exigir(intentoAviso(a)!==null,"Clave de aviso no válida.");
 exigir((a.tipo!=="normales"||f.getUTCDay()===5)&&(a.tipo!=="extras"||f.getUTCDay()===4),"Día de informe no válido.");
}
function cabecera(headers,nombre){return Object.entries(headers||{}).find(([k])=>k.toLowerCase()===nombre)?.[1];}
export function crearEmisorWebPush({webpush,clavePublica,clavePrivada,contacto,autorizarAviso,dispositivos,autorizarDispositivo,fetcher=globalThis.fetch,timeout=10000,habilitado=false,habilitarVehiculos=false,autorizarTransferencia,autorizarDispositivoTransferencia}){
 exigir(typeof webpush?.generateRequestDetails==="function"&&typeof fetcher==="function"&&typeof autorizarAviso==="function"&&typeof autorizarDispositivo==="function"&&typeof dispositivos?.listarActivas==="function"&&typeof dispositivos?.revocar==="function","Emisor Web Push sin configurar.");
 exigir(Number.isInteger(timeout)&&timeout>=1000&&timeout<=30000,"Tiempo de espera no válido.");
 exigir(typeof contacto==="string"&&/^mailto:[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(contacto),"Contacto Web Push no válido.");
 validarClaves(clavePublica,clavePrivada);
 if(habilitarVehiculos===true)exigir(typeof autorizarTransferencia==="function"&&typeof autorizarDispositivoTransferencia==="function","Autorización de vehículos sin configurar.");
 return Object.freeze({async notificar(aviso){
  const vehiculo=aviso?.tipo==="vehiculo_transferido";
  if(vehiculo)validarTransferencia(aviso);else validarAviso(aviso);
  if(habilitado!==true||(vehiculo&&habilitarVehiculos!==true))return {aceptado:false,rechazoDefinitivo:true};
  // El servidor resuelve la cuenta actual y la reserva. No usar identidad del navegador.
  const p=await (vehiculo?autorizarTransferencia:autorizarAviso)(aviso);
  if(p?.verificado!==true||!esUUID(p.propietario)||p.usuario_id!==aviso.usuario_id||p.empresa_id!==aviso.empresa_id)return {aceptado:false,rechazoDefinitivo:true};
  const lista=await dispositivos.listarActivas(p);
  exigir(Array.isArray(lista)&&lista.length<=10,"Lista de dispositivos no válida.");
  const avisoId=createHash("sha256").update(aviso.clave).digest("base64url");
  // El mensaje contiene únicamente tipo e identificador opaco.
  const payload=JSON.stringify({tipo:aviso.tipo,id:avisoId});
  const ttl=tipos.has(aviso.tipo)&&["normales","extras"].includes(aviso.tipo)?3600:300;
  let aceptados=0,inciertos=0;
  const vistos=new Set();
  for(const s of lista){
   let endpoint;
   try{validarSuscripcion(s);endpoint=validarEndpoint(s.endpoint);}catch(_){continue;}
   if(vistos.has(endpoint))continue;vistos.add(endpoint);
   // Volver a comprobar cuenta, consentimiento, reserva y suscripción justo antes de enviar.
   if(await (vehiculo?autorizarDispositivoTransferencia:autorizarDispositivo)(p,aviso,s)!==true)continue;
   try{
    // Sin Topic: Apple rechazó esa cabecera en el piloto real (BadWebPushTopic).
    // La reserva de avisos y el tag del receptor ya controlan los duplicados.
    const req=webpush.generateRequestDetails(s,payload,{TTL:ttl,urgency:"normal",contentEncoding:"aes128gcm",vapidDetails:{subject:contacto,publicKey:clavePublica,privateKey:clavePrivada}});
    exigir(req?.endpoint===endpoint&&req.method==="POST"&&req.body instanceof Uint8Array&&req.body.length>0&&req.body.length<=4096&&cabecera(req.headers,"content-encoding")==="aes128gcm"&&typeof cabecera(req.headers,"authorization")==="string"&&cabecera(req.headers,"topic")===undefined,"Solicitud Web Push no válida.");
    const r=await fetcher(endpoint,{method:"POST",headers:req.headers,body:req.body,redirect:"error",signal:AbortSignal.timeout(timeout)});
    // Aceptación por el proveedor no significa que el trabajador haya visto el aviso.
    if(r.status===201||r.status===202){aceptados++;continue;}
    if(r.status===404||r.status===410){
     try{await dispositivos.revocar(p,endpoint);}catch(_){}
     continue;
    }
    if(![400,401,403,413].includes(r.status))inciertos++;
   }catch(_){inciertos++;}
  }
  return {aceptado:aceptados>0,rechazoDefinitivo:aceptados===0&&inciertos===0,aceptados,inciertos};
 }});
}
