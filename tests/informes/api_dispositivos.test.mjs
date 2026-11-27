import test from "node:test";
import assert from "node:assert/strict";
import {crearApiDispositivos} from "../../server/informes/api_dispositivos.mjs";
const origen="https://prueba.example.invalid",base=origen+"/api/avisos/dispositivos/";
const p={verificado:true,usuario_id:"usuario-a",empresa_id:"empresa-a"};
const cred="Bearer prueba.token.ficticio";
function entorno(cambios={}){
 const estado={p,config:{...p,habilitado:true,clave_publica:"clave-publica",secreto:"no devolver"},registro:{...p,ok:true},baja:{ok:true},fallo:false},llamadas=[];
 const servicio={async configuracion(c){llamadas.push(["configuracion",c]);return estado.config;},async registrar(c,d){llamadas.push(["registrar",c,d]);if(estado.fallo)throw Error("secreto-interno");return estado.registro;},async revocar(c,d){llamadas.push(["revocar",c,d]);return estado.baja;}};
 const atender=crearApiDispositivos({origen,habilitado:true,autenticar:async c=>c===cred?estado.p:null,servicio,...cambios});
 const req=(ruta,{method="GET",body,headers={},url=base+ruta}={})=>atender(new Request(url,{method,headers:{authorization:cred,...(method==="POST"?{origin:origen,"content-type":"application/json"}:{}),...headers},...(body!==undefined?{body:typeof body==="string"?body:JSON.stringify(body)}:{})}));
 return {estado,llamadas,req};
}
test("01 configuración autenticada solo devuelve campos permitidos",async()=>{
 const e=entorno(),r=await e.req("configuracion");assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");assert.deepEqual(await r.json(),{habilitado:true,usuario_id:p.usuario_id,empresa_id:p.empresa_id,clave_publica:"clave-publica"});
});
test("02 API apagada no ejecuta servicios",async()=>{const e=entorno({habilitado:false});assert.equal((await e.req("configuracion")).status,503);assert.equal(e.llamadas.length,0);});
test("03 credencial ausente o inválida no ejecuta servicios",async()=>{const e=entorno();assert.equal((await e.req("configuracion",{headers:{authorization:""}})).status,401);assert.equal((await e.req("configuracion",{headers:{authorization:"Bearer otro.token.falso"}})).status,401);assert.equal(e.llamadas.length,0);});
test("04 identidad no verificada se rechaza",async()=>{const e=entorno();e.estado.p={...p,verificado:false};assert.equal((await e.req("configuracion")).status,401);});
test("05 origen y método restringidos",async()=>{const e=entorno();assert.equal((await e.req("registrar",{method:"POST",body:{suscripcion:{}},headers:{origin:"https://ajeno.invalid"}})).status,403);assert.equal((await e.req("registrar")).status,405);assert.equal((await e.req("configuracion",{url:base+"configuracion?otro=1"})).status,404);assert.equal((await e.req("enviar")).status,404);});
test("06 registro entrega únicamente la suscripción al servicio",async()=>{const e=entorno(),s={endpoint:"https://web.push.apple.com/prueba"};const r=await e.req("registrar",{method:"POST",body:{suscripcion:s}});assert.equal(r.status,200);assert.deepEqual(e.llamadas,[["registrar",cred,{suscripcion:s}]]);});
test("07 no admite identidad proporcionada por el navegador",async()=>{const e=entorno();const r=await e.req("registrar",{method:"POST",body:{suscripcion:{},usuario_id:"otro"}});assert.equal(r.status,400);assert.equal(e.llamadas.length,0);});
test("08 respuesta de otra identidad no confirma registro",async()=>{const e=entorno();e.estado.registro.usuario_id="otro";assert.equal((await e.req("registrar",{method:"POST",body:{suscripcion:{}}})).status,403);});
test("09 límite de bytes y JSON inválido",async()=>{const e=entorno();assert.equal((await e.req("registrar",{method:"POST",body:{suscripcion:"x".repeat(4096)}})).status,413);assert.equal((await e.req("registrar",{method:"POST",body:"{"})).status,400);assert.equal((await e.req("registrar",{method:"POST",body:{},headers:{"content-type":"text/plain"}})).status,415);assert.equal(e.llamadas.length,0);});
test("10 revocación confirmada por servidor",async()=>{const e=entorno(),endpoint="https://web.push.apple.com/prueba";assert.equal((await e.req("revocar",{method:"POST",body:{endpoint}})).status,200);e.estado.baja.ok=false;assert.equal((await e.req("revocar",{method:"POST",body:{endpoint}})).status,403);});
test("11 fallo interno no expone secretos",async()=>{const e=entorno();e.estado.fallo=true;const r=await e.req("registrar",{method:"POST",body:{suscripcion:{}}});assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/secreto-interno/);});
test("12 petición de otro sitio bloqueada aunque tenga token",async()=>{const e=entorno();assert.equal((await e.req("configuracion",{headers:{"sec-fetch-site":"cross-site"}})).status,403);assert.equal(e.llamadas.length,0);});
