import test from "node:test";
import assert from "node:assert/strict";
import {crearCorreoResend,crearWhatsAppMeta} from "../../server/informes/proveedores.mjs";
const id="00000000-0000-4000-8000-000000000001";
const pdf=Buffer.from("%PDF-1.4\nDocumento ficticio\n%%EOF\n");
const normal={idempotencia:id,destinatario:"demo@example.invalid",nombre:"normales_2026-11-23_2026-11-27.pdf",pdf};
const extra={idempotencia:id,destinatario:"+34000000000",nombre:"extras_2026-11-20_2026-11-26.pdf",pdf};
const respuesta=(datos,status=200)=>new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json"}});
function entorno(){
  const llamadas=[],permisos=[],estado={autorizar:true,respuestas:[],revocarTrasCarga:false};
  const autorizar=async p=>{permisos.push(p);return estado.autorizar&&!(estado.revocarTrasCarga&&llamadas.length>0);};
  const fetcher=async(url,init)=>{
    llamadas.push({url,init});
    const r=estado.respuestas.shift();
    if(r instanceof Error)throw r;
    if(!r)throw Error("Falta respuesta ficticia");
    return r;
  };
  const correo=crearCorreoResend({apiKey:"clave_ficticia",remitente:"prueba@example.invalid",autorizar,fetcher});
  const whatsapp=crearWhatsAppMeta({token:"token_ficticio",version:"v27.0",telefonoId:"1234567890",plantilla:"informe_horas_extras",idioma:"es",autorizar,fetcher});
  return {correo,whatsapp,llamadas,permisos,estado};
}
test("01 correo adjunta los bytes originales",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({id:"correo-1"})];
 assert.deepEqual(await e.correo.enviar(normal),{aceptado:true,comprobante:"correo-1"});
 const r=e.llamadas[0],p=JSON.parse(r.init.body);
 assert.equal(r.url,"https://api.resend.com/emails");assert.deepEqual(p.to,[normal.destinatario]);
 assert.equal(p.attachments[0].filename,normal.nombre);assert.deepEqual(Buffer.from(p.attachments[0].content,"base64"),pdf);
 assert.equal(r.init.redirect,"error");assert.equal(r.init.headers["Idempotency-Key"],"zentryx/"+id);
 assert.equal(p.tags[0].value,id);
});
test("02 correo sin autorización no contacta proveedor",async()=>{
 const e=entorno();e.estado.autorizar=false;
 assert.equal((await e.correo.enviar(normal)).rechazoDefinitivo,true);assert.equal(e.llamadas.length,0);
});
test("03 correo rechaza destinatarios múltiples",async()=>{
 const e=entorno();await assert.rejects(e.correo.enviar({...normal,destinatario:"a@example.invalid,b@example.invalid"}),/Destinatario/);assert.equal(e.llamadas.length,0);
});
test("04 correo con respuesta incompleta queda incierto",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({})];
 assert.deepEqual(await e.correo.enviar(normal),{aceptado:false,rechazoDefinitivo:false});
});
test("05 correo con rechazo explícito queda fallido",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({message:"prueba"},403)];
 assert.equal((await e.correo.enviar(normal)).rechazoDefinitivo,true);
});
test("06 correo con fallo de red no reintenta",async()=>{
 const e=entorno();e.estado.respuestas=[Error("red")];
 assert.equal((await e.correo.enviar(normal)).rechazoDefinitivo,false);assert.equal(e.llamadas.length,1);
});
test("07 conflicto o fallo temporal no da envío confirmado",async()=>{
 for(const status of [409,429,500]){
 const e=entorno();e.estado.respuestas=[respuesta({message:"prueba"},status)];
 assert.deepEqual(await e.correo.enviar(normal),{aceptado:false,rechazoDefinitivo:false});assert.equal(e.llamadas.length,1);
 }
});
test("08 WhatsApp carga PDF original y usa plantilla con media ID",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({id:"12345"}),respuesta({messages:[{id:"wamid.prueba"}]})];
 assert.deepEqual(await e.whatsapp.enviar(extra),{aceptado:true,comprobante:"wamid.prueba"});
 const [a,b]=e.llamadas;
 assert.equal(a.url,"https://graph.facebook.com/v27.0/1234567890/media");
 assert.equal(a.init.body.get("messaging_product"),"whatsapp");
 assert.equal(a.init.body.get("type"),"application/pdf");
 const file=a.init.body.get("file");
 assert.equal(file.name,extra.nombre);assert.deepEqual(Buffer.from(await file.arrayBuffer()),pdf);
 const payload=JSON.parse(b.init.body);
 assert.equal(b.url,"https://graph.facebook.com/v27.0/1234567890/messages");
 assert.equal(payload.to,extra.destinatario.slice(1));assert.equal(payload.type,"template");
 assert.equal(payload.template.name,"informe_horas_extras");
 assert.equal(payload.template.language.code,"es");
 assert.deepEqual(payload.template.components[0].parameters[0],{type:"document",document:{id:"12345",filename:extra.nombre}});
 assert.ok(!JSON.stringify(payload).includes('"link"'));
 assert.equal(e.permisos.length,2);
});
test("09 WhatsApp sin autorización no carga PDF",async()=>{
 const e=entorno();e.estado.autorizar=false;assert.equal((await e.whatsapp.enviar(extra)).rechazoDefinitivo,true);assert.equal(e.llamadas.length,0);
});
test("10 revocación después de carga impide el mensaje",async()=>{
 const e=entorno();e.estado.revocarTrasCarga=true;e.estado.respuestas=[respuesta({id:"12345"})];
 assert.equal((await e.whatsapp.enviar(extra)).rechazoDefinitivo,true);assert.equal(e.llamadas.length,1);
});
test("11 fallo de carga no envía mensaje",async()=>{
 for(const r of [Error("red"),respuesta({error:{message:"prueba"}},500),respuesta({})]){
  const e=entorno();e.estado.respuestas=[r];assert.equal((await e.whatsapp.enviar(extra)).rechazoDefinitivo,true);assert.equal(e.llamadas.length,1);
 }
});
test("12 caída al enviar mensaje queda incierta",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({id:"12345"}),Error("red")];
 assert.equal((await e.whatsapp.enviar(extra)).rechazoDefinitivo,false);assert.equal(e.llamadas.length,2);
});
test("13 WhatsApp exige comprobante de mensaje, no ID de carga",async()=>{
 const e=entorno();e.estado.respuestas=[respuesta({id:"12345"}),respuesta({messages:[{id:"12345"}]})];
 assert.deepEqual(await e.whatsapp.enviar(extra),{aceptado:false,rechazoDefinitivo:false});
});
test("14 WhatsApp rechaza teléfono incorrecto y documento de otro tipo",async()=>{
 const e=entorno();await assert.rejects(e.whatsapp.enviar({...extra,destinatario:"600000000"}),/Destinatario/);
 await assert.rejects(e.whatsapp.enviar({...extra,nombre:normal.nombre}),/Nombre/);
 assert.equal(e.llamadas.length,0);
});
test("15 falta configuración impide crear proveedor",()=>{
 assert.throws(()=>crearCorreoResend({}),/configurar/);
 assert.throws(()=>crearWhatsAppMeta({token:"token_ficticio",version:"https://otro.invalid",telefonoId:"12345",plantilla:"test",idioma:"es",autorizar:async()=>true}),/configurar/);
});
test("16 PDF no válido no sale del servidor",async()=>{
 const e=entorno();await assert.rejects(e.correo.enviar({...normal,pdf:Buffer.from("Documento que no es PDF")}),/PDF/);
 assert.equal(e.llamadas.length,0);
});
