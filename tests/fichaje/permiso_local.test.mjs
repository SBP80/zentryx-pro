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
t=now-1;await mal(s);t=base.vence_ms;await mal(s);
t=now;v=nuevo();assert.ok(await v.verificar(s,cuenta));
assert.throws(()=>crearVerificadorPermiso({origen:"http://example.invalid",emisorId,claveEmisorSPKI:spki,crypto}));
console.log("OK retroceso del reloj durante la sesión, caducidad y HTTPS obligatorio");
