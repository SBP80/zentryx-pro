import test from "node:test";
import assert from "node:assert/strict";
import {createECDH} from "node:crypto";
import {crearEmisorWebPush} from "../../server/informes/webpush.mjs";
const ec=createECDH("prime256v1");ec.generateKeys();
const pub=ec.getPublicKey().toString("base64url"),priv=ec.getPrivateKey().toString("base64url");
const cliente=createECDH("prime256v1");cliente.generateKeys();
const p={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"empresa-a"};
const sub={endpoint:"https://web.push.apple.com/prueba-ficticia",keys:{p256dh:cliente.getPublicKey().toString("base64url"),auth:Buffer.alloc(16,7).toString("base64url")}};
const aviso=(tipo="entrada",fecha="2026-11-27")=>({tipo,fecha,empresa_id:p.empresa_id,usuario_id:p.usuario_id,clave:JSON.stringify([p.empresa_id,p.usuario_id,fecha,tipo]),mensaje:"contenido privado que no se debe transmitir"});
function entorno(overrides={}){
 const estado={principal:p,lista:[sub],autorizado:true,status:201,error:false,cambiarURL:false,encoding:"aes128gcm"};
 const llamadas=[],generadas=[],bajas=[];
 const opts={clavePublica:pub,clavePrivada:priv,contacto:"mailto:prueba@example.invalid",habilitado:true,
 autorizarAviso:async()=>estado.principal,autorizarDispositivo:async()=>estado.autorizado,
 dispositivos:{async listarActivas(){return estado.lista;},async revocar(pr,ep){bajas.push(ep);return true;}},
 webpush:{generateRequestDetails(s,payload,o){generadas.push({s,payload,o});return {endpoint:estado.cambiarURL?"https://otro.invalid":s.endpoint,method:"POST",headers:{"Content-Encoding":estado.encoding,Authorization:"vapid prueba"},body:Buffer.from("cifrado-simulado")};}},
 fetcher:async(url,init)=>{llamadas.push({url,init});if(estado.error)throw Error("red");return {status:estado.status};}};
 return {api:crearEmisorWebPush({...opts,...overrides}),opts,estado,llamadas,generadas,bajas};
}
test("01 emite solicitud con payload mínimo, TTL y cifrado requerido",async()=>{
 const e=entorno();assert.equal((await e.api.notificar(aviso())).aceptado,true);
 const g=e.generadas[0],r=e.llamadas[0];assert.equal(g.o.contentEncoding,"aes128gcm");assert.equal(g.o.TTL,300);assert.equal(Object.hasOwn(g.o,"topic"),false);
 assert.deepEqual(Object.keys(JSON.parse(g.payload)).sort(),["id","tipo"]);assert.ok(!g.payload.includes("privado"));assert.equal(r.init.redirect,"error");assert.equal(r.url,sub.endpoint);
});
test("02 no envía con interruptor general desactivado",async()=>{const e=entorno({habilitado:false});assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);});
test("03 identidad ausente o de otra empresa bloquea el aviso",async()=>{
 const e=entorno();e.estado.principal=null;assert.equal((await e.api.notificar(aviso())).aceptado,false);
 e.estado.principal={...p,empresa_id:"otra"};assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);
});
test("04 dispositivo desautorizado no recibe mensajes",async()=>{const e=entorno();e.estado.autorizado=false;assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);});
test("05 endpoint no permitido no se contacta",async()=>{const e=entorno();e.estado.lista=[{...sub,endpoint:"https://127.0.0.1/prueba"}];assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);});
test("06 biblioteca no puede cambiar la URL ni el cifrado",async()=>{
 const e=entorno();e.estado.cambiarURL=true;assert.equal((await e.api.notificar(aviso())).aceptado,false);
 e.estado.cambiarURL=false;e.estado.encoding="aesgcm";assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);
});
test("07 suscripción caducada se desactiva sin reintento",async()=>{const e=entorno();e.estado.status=410;assert.equal((await e.api.notificar(aviso())).rechazoDefinitivo,true);assert.deepEqual(e.bajas,[sub.endpoint]);assert.equal(e.llamadas.length,1);});
test("08 fallo de red queda incierto",async()=>{const e=entorno();e.estado.error=true;const r=await e.api.notificar(aviso());assert.equal(r.aceptado,false);assert.equal(r.inciertos,1);assert.equal(e.llamadas.length,1);});
test("09 error temporal no se registra como recibido",async()=>{const e=entorno();e.estado.status=429;const r=await e.api.notificar(aviso());assert.equal(r.aceptado,false);assert.equal(r.rechazoDefinitivo,false);});
test("10 dispositivos repetidos solo se contactan una vez",async()=>{const e=entorno();e.estado.lista=[sub,sub];assert.equal((await e.api.notificar(aviso())).aceptados,1);assert.equal(e.llamadas.length,1);});
test("11 informe respeta su día y un TTL distinto",async()=>{const e=entorno();await e.api.notificar(aviso("normales"));assert.equal(e.generadas[0].o.TTL,3600);await assert.rejects(e.api.notificar(aviso("extras")),/Día/);});
test("12 claves públicas y privadas deben coincidir",()=>{const otra=createECDH("prime256v1");otra.generateKeys();assert.throws(()=>entorno({clavePublica:otra.getPublicKey().toString("base64url")}),/no coinciden/);});
test("13 no acepta clave del aviso modificada",async()=>{const e=entorno();await assert.rejects(e.api.notificar({...aviso(),clave:"falso"}),/Clave de aviso/);assert.equal(e.llamadas.length,0);});
test("14 ausencia de suscripciones no simula entrega",async()=>{const e=entorno();e.estado.lista=[];assert.equal((await e.api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);});

test("15 rechaza Topic añadido por la biblioteca antes de contactar Apple",async()=>{
 const e=entorno();const original=e.opts.webpush.generateRequestDetails;
 const api=crearEmisorWebPush({...e.opts,webpush:{generateRequestDetails(...args){const r=original(...args);r.headers.ToPiC="prueba";return r;}}});
 assert.equal((await api.notificar(aviso())).aceptado,false);assert.equal(e.llamadas.length,0);
});
test("16 todos los tipos de aviso se preparan sin Topic",async()=>{
 const e=entorno();
 for(const tipo of ["entrada","inicio_comida","fin_comida","salida","normales","extras"])await e.api.notificar(aviso(tipo,tipo==="extras"?"2026-11-26":"2026-11-27"));
 assert.equal(e.llamadas.length,6);
 for(const g of e.generadas){assert.equal(Object.hasOwn(g.o,"topic"),false);assert.equal(g.o.contentEncoding,"aes128gcm");}
});

test("17 segundo aviso conserva el tipo y tiene identificador opaco distinto",async()=>{
 const e=entorno(),a=aviso();await e.api.notificar(a);
 await e.api.notificar({...a,intento:2,clave:JSON.stringify([...JSON.parse(a.clave),2])});
 const [x,y]=e.generadas.map(g=>JSON.parse(g.payload));assert.equal(x.tipo,y.tipo);assert.notEqual(x.id,y.id);
 await assert.rejects(e.api.notificar({...a,intento:2}),/Clave de aviso/);
 const n=aviso("normales");await assert.rejects(e.api.notificar({...n,intento:2,clave:JSON.stringify([...JSON.parse(n.clave),2])}),/Clave de aviso/);
});
