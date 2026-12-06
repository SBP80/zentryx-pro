import assert from "node:assert/strict";
import {webcrypto as crypto} from "node:crypto";
import {crearVerificadorPermiso,MAX_PERMISO_MS} from "../../pruebas/fichaje-local/src/core/permiso_local_v1001.mjs";
const enc=new TextEncoder(),b64=b=>Buffer.from(b).toString("base64url");
const origen="https://fichaje.example.invalid",emisorId="zx-pruebas-1",now=1800000000000;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const cuenta={entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(1),usuario_id:id(2)};
const emisor=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const otro=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const dispositivo=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const spki=await crypto.subtle.exportKey("spki",emisor.publicKey),credencial_spki=b64(await crypto.subtle.exportKey("spki",dispositivo.publicKey)),credencial_id=b64(crypto.getRandomValues(new Uint8Array(32)));
const base={version:1,emisor:emisorId,audiencia:origen,permiso_id:id(3),cuenta,alcance:"fichaje_local_pruebas",emitido_ms:now-1000,vence_ms:now+3600000,credencial_id,credencial_spki};
let t=now;
const nuevo=()=>crearVerificadorPermiso({origen,emisorId,claveEmisorSPKI:spki,crypto,reloj:()=>t});
let v=nuevo();
async function firmar(p,priv=emisor.privateKey){const d=enc.encode(JSON.stringify(p));return {contenido:b64(d),firma:b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},priv,d))};}
const s=await firmar(base),r=await v.verificar(s,cuenta);assert.deepEqual(r.cuenta,cuenta);assert.equal(r.soloLocal,true);assert.equal(r.permisoId,id(3));assert.equal(r.venceMs,base.vence_ms);assert.equal(b64(r.credencialId),credencial_id);
console.log("OK permiso firmado y vinculado a cuenta, origen y credencial");
const mal=async(s,c=cuenta)=>assert.rejects(v.verificar(s,c),{codigo:"ZX_PERMISO_LOCAL_INVALIDO"});
await mal(await firmar(base,otro.privateKey));
await mal({...s,contenido:b64(enc.encode(JSON.stringify({...base,vence_ms:now+7200000})))});
await mal({...s,firma:s.firma+"="});await mal({...s,token:"extra"});
await mal(s,{...cuenta,usuario_id:id(9)});await mal(s,{...cuenta,entorno:"produccion"});
for(const p of [{version:2},{emisor:"otro"},{audiencia:"https://otro.example.invalid"},{cuenta:{...cuenta,empresa_id:"otra"}},{cuenta:{...cuenta,propietario:id(7)}},{alcance:"escritura_remota"},{emitido_ms:now+1},{vence_ms:now},{vence_ms:base.emitido_ms+MAX_PERMISO_MS+1},{emitido_ms:now,vence_ms:now},{credencial_id:"!"},{credencial_spki:"YWJj"},{permiso_id:"no-uuid"},{token:"extra"}]){
 await mal(await firmar({...base,...p}));
}
console.log("OK 20 rechazos de alteración, identidad, alcance, firma y fechas");
t=now-1;await mal(s);t=now+1;await mal(s);t=base.vence_ms;await mal(s);
t=now;v=nuevo();assert.ok(await v.verificar(s,cuenta));
assert.throws(()=>crearVerificadorPermiso({origen:"http://example.invalid",emisorId,claveEmisorSPKI:spki,crypto}));
console.log("OK retroceso del reloj durante la sesión, caducidad y HTTPS obligatorio");

import {crearSesionLocal} from "../../pruebas/fichaje-local/src/core/sesion_local_v1001.mjs";
function derLocal(raw){
 const partes=[raw.slice(0,32),raw.slice(32)].map(a=>{let i=0;while(i<a.length-1&&a[i]===0)i++;const b=a.slice(i);return Uint8Array.from([2,b.length+(b[0]&128?1:0),...(b[0]&128?[0]:[]),...b]);});
 return Uint8Array.from([48,partes[0].length+partes[1].length,...partes[0],...partes[1]]);
}
async function pruebaLocal(opciones,{flags=5,clave=dispositivo.privateKey}={}){
 const clientDataJSON=enc.encode(JSON.stringify({type:"webauthn.get",challenge:b64(opciones.challenge),origin:origen,crossOrigin:false}));
 const authenticatorData=new Uint8Array(37);
 authenticatorData.set(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(new URL(origen).hostname))));
 authenticatorData[32]=flags;
 const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",clientDataJSON));
 const signature=derLocal(new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},clave,Uint8Array.from([...authenticatorData,...hash]))));
 return {type:"public-key",rawId:Buffer.from(credencial_id,"base64url"),response:{clientDataJSON,authenticatorData,signature}};
}
const crear=()=>crearSesionLocal({origen,emisorId,claveEmisorSPKI:spki,crypto,reloj:()=>t});
const denegada={codigo:"ZX_SESION_LOCAL_DENEGADA"};
t=now;let sesion=crear();
assert.equal(sesion.consultar(),null);
await assert.rejects(sesion.confirmar({}),denegada);
await assert.rejects(sesion.preparar(s,{...cuenta,usuario_id:id(9)}),denegada);
let opciones=await sesion.preparar(s,cuenta);assert.equal(sesion.consultar(),null);
let prueba=await pruebaLocal(opciones);const autorizada=await sesion.confirmar(prueba);
assert.equal(autorizada.soloLocal,true);assert.equal(autorizada.sesionServidor,false);assert.equal(autorizada.envioPermitido,false);
assert.deepEqual(autorizada.cuenta,cuenta);assert.ok(Object.isFrozen(autorizada.cuenta));assert.equal(sesion.consultar(),autorizada);
await assert.rejects(sesion.confirmar(prueba),denegada);
sesion.cerrar();assert.equal(sesion.consultar(),null);
console.log("OK permiso y presencia obligatorios, cierre y no reutilización");
opciones=await sesion.preparar(s,cuenta);await assert.rejects(sesion.confirmar(await pruebaLocal(opciones,{flags:1})),denegada);assert.equal(sesion.consultar(),null);
opciones=await sesion.preparar(s,cuenta);await assert.rejects(sesion.confirmar(await pruebaLocal(opciones,{clave:otro.privateKey})),denegada);assert.equal(sesion.consultar(),null);
opciones=await sesion.preparar(s,cuenta);prueba=await pruebaLocal(opciones);sesion.cerrar();await assert.rejects(sesion.confirmar(prueba),denegada);
opciones=await sesion.preparar(s,cuenta);prueba=await pruebaLocal(opciones);let comprobacion=sesion.confirmar(prueba);sesion.cerrar();await assert.rejects(comprobacion,denegada);assert.equal(sesion.consultar(),null);
let preparacion=sesion.preparar(s,cuenta);sesion.cerrar();await assert.rejects(preparacion,denegada);assert.equal(sesion.consultar(),null);
opciones=await sesion.preparar(s,cuenta);prueba=await pruebaLocal(opciones);await sesion.preparar(s,cuenta);await assert.rejects(sesion.confirmar(prueba),denegada);assert.equal(sesion.consultar(),null);
console.log("OK presencia inválida, firma ajena, cancelación, concurrencia y reto anterior");
opciones=await sesion.preparar(s,cuenta);prueba=await pruebaLocal(opciones);t=base.vence_ms;await assert.rejects(sesion.confirmar(prueba),denegada);assert.equal(sesion.consultar(),null);
t=now;sesion=crear();opciones=await sesion.preparar(s,cuenta);await sesion.confirmar(await pruebaLocal(opciones));t=base.vence_ms;assert.equal(sesion.consultar(),null);
t=now;sesion=crear();opciones=await sesion.preparar(s,cuenta);await sesion.confirmar(await pruebaLocal(opciones));t=now-1;assert.equal(sesion.consultar(),null);t=now+1;await assert.rejects(sesion.preparar(s,cuenta),denegada);
console.log("OK caducidad antes y después de abrir sesión; bloqueo por retroceso del reloj");

 // Reinicio simulado: solo se conserva el sobre firmado, nunca la sesión ni el reto.
 t=now;
 const anterior=crear();
 const retoAnterior=await anterior.preparar(s,cuenta);
 const pruebaAnterior=await pruebaLocal(retoAnterior);
 await anterior.confirmar(pruebaAnterior);
 const guardado=JSON.stringify(s);
 const reinicio=crear();
 assert.equal(reinicio.consultar(),null);
 await assert.rejects(reinicio.confirmar(pruebaAnterior),denegada);
 const retoNuevo=await reinicio.preparar(JSON.parse(guardado),cuenta);
 assert.notEqual(b64(retoNuevo.challenge),b64(retoAnterior.challenge));
 await assert.rejects(reinicio.confirmar(pruebaAnterior),denegada);
 assert.equal(reinicio.consultar(),null);
 const retoValido=await reinicio.preparar(JSON.parse(guardado),cuenta);
 assert.equal((await reinicio.confirmar(await pruebaLocal(retoValido))).envioPermitido,false);
 t=base.vence_ms;
 const caducado=crear();
 await assert.rejects(caducado.preparar(JSON.parse(guardado),cuenta),denegada);
 assert.equal(caducado.consultar(),null);
 console.log("OK reinicio simulado: sobre firmado, reto nuevo, rechazo de repetición y caducidad");

// El sobre persistido no autoriza otra cuenta tras reiniciar.
t=now;
for(const otraCuenta of [{...cuenta,usuario_id:id(9)},{...cuenta,propietario:id(7)},{...cuenta,empresa_id:"otra"},{...cuenta,entorno:"produccion"}]){
 const otraSesion=crear();
 await assert.rejects(otraSesion.preparar(JSON.parse(guardado),otraCuenta),denegada);
 assert.equal(otraSesion.consultar(),null);
}
console.log("OK reinicio: permiso persistido rechazado para otra cuenta, empresa o entorno");

import {crearRelojPersistente} from "../../pruebas/fichaje-local/src/core/reloj_persistente_v1001.mjs";
let marca=now, hora=now;
const avanzarMaximo=async t=>{if(!Number.isSafeInteger(marca)||t<marca)throw Error("marca");marca=t;return marca;};
const relojNuevo=()=>crearRelojPersistente({avanzarMaximo,reloj:()=>hora});
let rp=relojNuevo();
assert.equal(await rp.comprobar(),now);
hora=now+100;assert.equal(await rp.comprobar(),hora);
rp=relojNuevo();hora=now+99;
await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
hora=now+200;await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
rp=relojNuevo();assert.equal(await rp.comprobar(),hora);
marca=null;rp=relojNuevo();await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
rp=crearRelojPersistente({avanzarMaximo:async()=>undefined,reloj:()=>hora});
await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
console.log("OK reloj persistente simulado: reinicio, retroceso, bloqueo y almacenamiento inválido");

marca=now;hora=now+300;
let llamadas=0,activas=0;
rp=crearRelojPersistente({reloj:()=>hora++,avanzarMaximo:async t=>{
 assert.equal(++activas,1);
 await Promise.resolve();
 llamadas++;activas--;return avanzarMaximo(t);
}});
assert.deepEqual(await Promise.all([rp.comprobar(),rp.comprobar(),rp.comprobar()]),[now+300,now+301,now+302]);
assert.equal(llamadas,3);
rp=crearRelojPersistente({reloj:()=>hora,avanzarMaximo:async()=>{throw Error("fallo almacenamiento");}});
await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
await assert.rejects(rp.comprobar(),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
console.log("OK reloj persistente: concurrencia serializada y fallo de almacenamiento");

import {crearSesionLocalPersistente} from "../../pruebas/fichaje-local/src/core/sesion_local_persistente_v1001.mjs";
let marcaSesion=now,tSesion=now;
const avanceSesion=async t=>{if(!Number.isSafeInteger(marcaSesion)||t<marcaSesion)throw Error("Marca inválida");marcaSesion=t;return t;};
const nuevaPersistente=(op={})=>crearSesionLocalPersistente({origen,emisorId,claveEmisorSPKI:spki,crypto,reloj:()=>tSesion,avanzarMaximo:avanceSesion,...op});
let local=nuevaPersistente();
let reto=await local.preparar(s,cuenta);assert.equal(await local.consultar(),null);
await local.confirmar(await pruebaLocal(reto));assert.equal((await local.consultar()).envioPermitido,false);
tSesion=now+1000;assert.ok(await local.consultar());assert.equal(marcaSesion,tSesion);
local.cerrar();assert.equal(await local.consultar(),null);
local=nuevaPersistente();tSesion=now+999;
await assert.rejects(local.preparar(s,cuenta),denegada);tSesion=now+2000;await assert.rejects(local.preparar(s,cuenta),denegada);
local=nuevaPersistente();reto=await local.preparar(s,cuenta);await local.confirmar(await pruebaLocal(reto));assert.ok(await local.consultar());
marcaSesion=null;assert.equal(await local.consultar(),null);
console.log("OK sesión persistente: retroceso entre reinicios, bloqueo y marca ausente");
marcaSesion=now;tSesion=now;
local=nuevaPersistente();reto=await local.preparar(s,cuenta);marcaSesion=now+1;
await assert.rejects(local.confirmar(await pruebaLocal(reto)),denegada);assert.equal(await local.consultar(),null);
marcaSesion=now;local=nuevaPersistente();reto=await local.preparar(s,cuenta);await local.confirmar(await pruebaLocal(reto));tSesion=base.vence_ms;assert.equal(await local.consultar(),null);
console.log("OK sesión persistente: comprobación antes de confirmar y caducidad");
tSesion=now;marcaSesion=now;
local=nuevaPersistente({limiteMs:20,avanzarMaximo:()=>new Promise(()=>{})});
await assert.rejects(local.preparar(s,cuenta),denegada);await assert.rejects(local.preparar(s,cuenta),denegada);assert.equal(await local.consultar(),null);
local=nuevaPersistente();let pendienteLocal=local.preparar(s,cuenta);local.cerrar();await assert.rejects(pendienteLocal,denegada);assert.equal(await local.consultar(),null);
local=nuevaPersistente();reto=await local.preparar(s,cuenta);const respuestaLocal=await pruebaLocal(reto);pendienteLocal=local.confirmar(respuestaLocal);local.cerrar();await assert.rejects(pendienteLocal,denegada);assert.equal(await local.consultar(),null);
console.log("OK sesión persistente: límite de espera, cancelación y resultados tardíos");

import {crearEmisorPermisoLocal} from "../../server/fichaje/emisor_permiso_local_candidato_v1001.mjs";
const firmaServidor=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
const publicaServidor=await crypto.subtle.exportKey("spki",firmaServidor.publicKey);
let relojServidor=now,autorizacionServidor={...cuenta,sesion_id:id(50),sesion_vigente:true,fichaje_autorizado:true};
const depsServidor={origen,emisorId,clavePrivada:firmaServidor.privateKey,crypto,reloj:()=>relojServidor,autorizar:async token=>token==="fixture-auth"?autorizacionServidor:null};
const entradaServidor={token:"fixture-auth",credencialId:Buffer.from(credencial_id,"base64url"),clavePublicaSPKI:Buffer.from(credencial_spki,"base64url")};
const deniegaEmision={codigo:"ZX_EMISION_DENEGADA"};
await assert.rejects(crearEmisorPermisoLocal(depsServidor).preparar(entradaServidor),deniegaEmision);
const issuer=crearEmisorPermisoLocal({...depsServidor,habilitar:true});
const verifServidor=crearVerificadorPermiso({origen,emisorId,claveEmisorSPKI:publicaServidor,crypto,reloj:()=>relojServidor});
await assert.rejects(issuer.preparar({...entradaServidor,token:"incorrecto"}),deniegaEmision);
let retoServidor=await issuer.preparar(entradaServidor);
let asercionServidor=await pruebaLocal(retoServidor.opciones);
const permisoServidor=await issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor});
const validadoServidor=await verifServidor.verificar(permisoServidor,cuenta);
assert.equal(validadoServidor.soloLocal,true);assert.equal(validadoServidor.venceMs-now,86400000);
await assert.rejects(issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor}),deniegaEmision);
retoServidor=await issuer.preparar(entradaServidor);asercionServidor=await pruebaLocal(retoServidor.opciones,{flags:1});
await assert.rejects(issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor}),deniegaEmision);
retoServidor=await issuer.preparar(entradaServidor);asercionServidor=await pruebaLocal(retoServidor.opciones);
autorizacionServidor={...autorizacionServidor,fichaje_autorizado:false};
await assert.rejects(issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor}),deniegaEmision);
await assert.rejects(issuer.preparar(entradaServidor),deniegaEmision);
autorizacionServidor={...autorizacionServidor,fichaje_autorizado:true};
retoServidor=await issuer.preparar(entradaServidor);asercionServidor=await pruebaLocal(retoServidor.opciones);
autorizacionServidor={...autorizacionServidor,sesion_id:id(51)};
await assert.rejects(issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor}),deniegaEmision);
retoServidor=await issuer.preparar(entradaServidor);asercionServidor=await pruebaLocal(retoServidor.opciones);
relojServidor=now+60000;
await assert.rejects(issuer.confirmar({token:"fixture-auth",retoId:retoServidor.retoId,asercion:asercionServidor}),deniegaEmision);
console.log("OK emisor servidor: firma verificable, alcance local, denegación sin sesión/permiso, reto único, presencia y caducidad");
