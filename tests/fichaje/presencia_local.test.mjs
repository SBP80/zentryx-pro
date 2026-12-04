import assert from "node:assert/strict";
import {webcrypto as crypto} from "node:crypto";
import {crearVerificadorPresencia} from "../../pruebas/fichaje-local/src/core/verificador_presencia_local_v1001.mjs";
const origen="https://fichaje.example.invalid",rpId=new URL(origen).hostname,enc=new TextEncoder(),id=crypto.getRandomValues(new Uint8Array(32));
const par=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const spki=await crypto.subtle.exportKey("spki",par.publicKey);
let reloj=1800000000000;
const v=crearVerificadorPresencia({origen,credencialId:id,clavePublicaSPKI:spki,crypto,reloj:()=>reloj});
function der(raw){
 const partes=[raw.slice(0,32),raw.slice(32)].map(a=>{let i=0;while(i<a.length-1&&a[i]===0)i++;const b=a.slice(i);return Uint8Array.from([2,b.length+(b[0]&128?1:0),...(b[0]&128?[0]:[]),...b]);});
 return Uint8Array.from([48,partes[0].length+partes[1].length,...partes[0],...partes[1]]);
}
async function asercion(opts,{flags=5,host=rpId,origin=origen,challenge=Buffer.from(opts.challenge).toString("base64url"),rawId=id,crossOrigin=false,alterar=false,type="webauthn.get"}={}){
 const clientDataJSON=enc.encode(JSON.stringify({type,challenge,origin,crossOrigin}));
 const authenticatorData=new Uint8Array(37);
 authenticatorData.set(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(host))));authenticatorData[32]=flags;
 const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",clientDataJSON));
 const msg=Uint8Array.from([...authenticatorData,...hash]);
 const signature=der(new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},par.privateKey,msg)));
 if(alterar)signature[signature.length-1]^=1;
 return {type:"public-key",rawId,response:{clientDataJSON,authenticatorData,signature}};
}
const rechazo=async c=>assert.rejects(v.verificar(c),{codigo:"ZX_PRESENCIA_NO_VERIFICADA"});
let o=v.solicitar();assert.equal(o.userVerification,"required");assert.equal(o.rpId,rpId);assert.deepEqual(o.allowCredentials[0].id,id);assert.equal(o.challenge.length,32);
let c=await asercion(o);assert.deepEqual(await v.verificar(c),{presenciaVerificada:true,verificadoEn:reloj,soloLocal:true});await rechazo(c);
console.log("OK prueba firmada y rechazo de reutilización");
for(const cfg of [{flags:1},{flags:4},{flags:0},{flags:133},{flags:21},{host:"otro.example.invalid"},{origin:"https://otro.example.invalid"},{challenge:"incorrecto"},{rawId:new Uint8Array(32)},{crossOrigin:true},{alterar:true},{type:"webauthn.create"}]){
 o=v.solicitar();await rechazo(await asercion(o,cfg));
}
console.log("OK 12 rechazos de prueba inválida");
o=v.solicitar();c=await asercion(o);reloj+=60000;await rechazo(c);
o=v.solicitar();c=await asercion(o);reloj-=1;await rechazo(c);
o=v.solicitar();c=await asercion(o);v.cancelar();await rechazo(c);
o=v.solicitar();c=await asercion(o);v.solicitar();await rechazo(c);
assert.throws(()=>crearVerificadorPresencia({origen:"http://example.invalid",credencialId:id,clavePublicaSPKI:spki,crypto}));
console.log("OK caducidad, reloj, cancelación, reemplazo de reto y HTTPS obligatorio");
