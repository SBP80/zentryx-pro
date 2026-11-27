import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createContext,runInContext} from "node:vm";
import {webcrypto} from "node:crypto";
const archivoJS=readFileSync(new URL("../../src/core/informes_archivo.js",import.meta.url),"utf8");
const envioJS=readFileSync(new URL("../../src/core/informes_envio.js",import.meta.url),"utf8");
const pdf=new Blob(["%PDF-1.4\nDocumento ficticio\n%%EOF\n"],{type:"application/pdf"});
const extra={desde:"2026-11-20",hasta:"2026-11-26",avisos:[],filas:[{estado:"Registrado"}]};
const normal={desde:"2026-11-23",hasta:"2026-11-27"};
function entorno(simulacion=true){
  const window={},datos=new Map(),registros=[],llamadas=[];
  let ses={id:"u",empresa_id:"empresa-a"};
  const control={cambiarPreparacion:null,cambiarConfirmacion:null,error:null,antesConfirmar:null};
  const localStorage={getItem:k=>k==="zentryx_session"?JSON.stringify(ses):null};
  const ctx=createContext({window,localStorage,Blob,crypto:webcrypto});
  runInContext(archivoJS,ctx);runInContext(envioJS,ctx);
  const api=window.ZX_ENVIO_INFORMES;
  const transporte={simulacion,
    async preparar(r){
      llamadas.push("preparar");
      const sha=await window.ZX_ARCHIVO_INFORMES.hash(r.pdf);
      const anterior=[...datos.values()].find(x=>x.reg.tipo===r.tipo&&x.reg.desde===r.desde&&x.reg.sha256===sha);
      if(anterior)return {...anterior.reg};
      const reg={id:"10000000-0000-4000-8000-"+String(datos.size+1).padStart(12,"0"),usuario_id:ses.id,tipo:r.tipo,desde:r.desde,hasta:r.hasta,sha256:sha,destinatario:r.tipo==="normales"?"demo@example.invalid":"+34000000000",estado:"preparado"};
      datos.set(reg.id,{reg,pdf:r.pdf});
      return {...reg,...(control.cambiarPreparacion||{})};
    },
    async confirmar({id,sha256}){
      llamadas.push("confirmar");
      if(control.antesConfirmar)await control.antesConfirmar();
      if(control.error)throw control.error;
      const d=datos.get(id);
      if(!d||d.reg.sha256!==sha256)throw Error("Prueba: documento no válido");
      if(d.reg.estado==="preparado"){
        d.reg={...d.reg,estado:simulacion?"simulado":"enviado",comprobante:"prueba-"+id,enviado_en:"2026-11-27T18:00:00Z"};
        registros.push(d.reg);
      }
      return {...d.reg,...(control.cambiarConfirmacion||{})};
    },
    async listar({tipo}){return registros.filter(r=>r.tipo===tipo);},
    async obtener({id}){return datos.get(id)?.pdf;}
  };
  window.ZX_ENVIO_INFORMES_TRANSPORTE=transporte;
  window.ZX_ARCHIVO_INFORMES_TRANSPORTE=transporte;
  return {api,archivo:window.ZX_ARCHIVO_INFORMES,window,control,llamadas,datos,registros,cambiarSesion:v=>{ses=v;}};
}
test("01 sin transporte no se habilita el envío",async()=>{
  const e=entorno();delete e.window.ZX_ENVIO_INFORMES_TRANSPORTE;
  assert.equal(e.api.disponible(),false);assert.equal(await e.api.preparar("extras",extra,pdf),null);
});
test("02 preparar muestra el destino y no envía",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);
  assert.equal(p.canal,"WhatsApp");assert.equal(p.destinatario,"+34000000000");assert.equal(p.simulacion,true);
  assert.equal(e.llamadas.join(","),"preparar");assert.equal(e.registros.length,0);
});
test("03 confirmación archiva el PDF original",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);
  const r=await p.enviar();assert.equal(r.ok,true);assert.equal(r.simulacion,true);
  const filas=await e.archivo.listar("extras");
  assert.equal(filas.length,1);assert.equal(await (await e.archivo.obtener(filas[0])).text(),await pdf.text());
  assert.equal((await e.archivo.listar("normales")).length,0);
});
test("04 parte ordinario conserva canal y archivo independiente",async()=>{
  const e=entorno(),p=await e.api.preparar("normales",normal,pdf);
  assert.equal(p.canal,"Correo electrónico");await p.enviar();
  assert.equal((await e.archivo.listar("normales")).length,1);assert.equal((await e.archivo.listar("extras")).length,0);
});
test("05 doble pulsación no repite envío",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);
  const r=await Promise.allSettled([p.enviar(),p.enviar()]);
  assert.equal(r.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(e.llamadas.filter(x=>x==="confirmar").length,1);
  await assert.rejects(p.enviar(),/No repitas/);
});
test("06 informe enviado se bloquea al abrirlo de nuevo",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);await p.enviar();
  const q=await e.api.preparar("extras",extra,pdf);assert.equal(q.bloqueado,true);assert.match(q.mensaje,/ya figura/);
});
test("07 respuesta sin coincidencia de huella se rechaza",async()=>{
  const e=entorno();e.control.cambiarPreparacion={sha256:"a".repeat(64)};
  await assert.rejects(e.api.preparar("extras",extra,pdf),/no ha confirmado/);
});
test("08 comprobante ausente no confirma el envío",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);e.control.cambiarConfirmacion={comprobante:null};
  await assert.rejects(p.enviar(),/no confirmado/);assert.equal(p.bloqueado,true);
});
test("09 error de red no habilita otra confirmación",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);e.control.error=Error("Conexión perdida");
  await assert.rejects(p.enviar(),/Conexión perdida/);assert.equal(p.bloqueado,true);
  await assert.rejects(p.enviar(),/No repitas/);
});
test("10 cambio de sesión impide confirmar",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);e.cambiarSesion({id:"otro",empresa_id:"empresa-a"});
  await assert.rejects(p.enviar(),/sesión ha cambiado/);assert.equal(e.llamadas.length,1);
});
test("11 cambio de destinatario en respuesta no se acepta",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);e.control.cambiarConfirmacion={destinatario:"+34111111111"};
  await assert.rejects(p.enviar(),/no confirmado/);assert.equal(p.bloqueado,true);
});
test("12 periodo incorrecto o semana pendiente no se prepara",async()=>{
  const e=entorno();
  await assert.rejects(e.api.preparar("extras",{...extra,hasta:"2026-11-27"},pdf),/Periodo/);
  await assert.rejects(e.api.preparar("extras",{...extra,avisos:["Pendiente"]},pdf),/incompleta/);
  await assert.rejects(e.api.preparar("extras",{...extra,filas:[{estado:"Día futuro"}]},pdf),/incompleta/);
  assert.equal(e.llamadas.length,0);
});
test("13 parte ordinario borrador no se envía realmente",async()=>{
  const e=entorno(false);await assert.rejects(e.api.preparar("normales",normal,pdf),/no está habilitado/);assert.equal(e.llamadas.length,0);
});
test("14 simulación y envío real no se confunden",async()=>{
  const e=entorno(),p=await e.api.preparar("extras",extra,pdf);e.control.cambiarConfirmacion={estado:"enviado"};
  await assert.rejects(p.enviar(),/no confirmado/);
});
test("15 PDF inválido no llega al servidor",async()=>{
  const e=entorno();await assert.rejects(e.api.preparar("extras",extra,new Blob(["No es un PDF"],{type:"application/pdf"})),/PDF no válido/);assert.equal(e.llamadas.length,0);
});
