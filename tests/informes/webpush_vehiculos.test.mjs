// V4: pruebas con Web Push y transporte simulados. Sin envío real.
import test from "node:test";
import assert from "node:assert/strict";
import {createECDH,createHash} from "node:crypto";
import {crearEmisorWebPush} from "../../server/informes/webpush.mjs";
const uuid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const p={verificado:true,propietario:uuid(1),usuario_id:uuid(2),empresa_id:"empresa-ficticia"};
const op=uuid(3);
const veh={tipo:"vehiculo_transferido",empresa_id:p.empresa_id,usuario_id:p.usuario_id,fecha:"2026-11-29",intento:1,operacion_id:op,clave:JSON.stringify([p.empresa_id,p.usuario_id,"vehiculo_transferido",op])};
const laboral={tipo:"entrada",empresa_id:p.empresa_id,usuario_id:p.usuario_id,fecha:"2026-11-29",intento:2,clave:JSON.stringify([p.empresa_id,p.usuario_id,"2026-11-29","entrada",2])};
const ec=createECDH("prime256v1");ec.setPrivateKey(Buffer.alloc(32,7));
const pub=ec.getPublicKey().toString("base64url"),priv=ec.getPrivateKey().toString("base64url");
// Clave de suscripción ficticia, independiente de cualquier dispositivo real.
const sub={endpoint:"https://fcm.googleapis.com/fcm/send/zx-ficticio",keys:{p256dh:pub,auth:Buffer.alloc(16,7).toString("base64url")}};
function entorno(opciones={}){
 const e={llamadas:[],payloads:[],peticiones:[],cuenta:p,permitido:true,estado:201};
 const emisor=crearEmisorWebPush({
  webpush:{generateRequestDetails(s,payload,opts){e.payloads.push({payload:JSON.parse(payload),opts});return {endpoint:s.endpoint,method:"POST",body:new Uint8Array([1,2]),headers:{"content-encoding":"aes128gcm",authorization:"ficticio"}};}},
  clavePublica:pub,clavePrivada:priv,contacto:"mailto:pruebas@example.invalid",habilitado:true,habilitarVehiculos:true,
  autorizarAviso:async a=>{e.llamadas.push("laboral");return e.cuenta;},
  autorizarTransferencia:async a=>{e.llamadas.push("transferencia");return e.cuenta;},
  autorizarDispositivo:async()=>{e.llamadas.push("dispositivo laboral");return e.permitido;},
  autorizarDispositivoTransferencia:async()=>{e.llamadas.push("dispositivo transferencia");return e.permitido;},
  dispositivos:{async listarActivas(){return [sub,sub]},async revocar(){e.llamadas.push("revocar")}},
  async fetcher(endpoint,init){e.peticiones.push({endpoint,init});return {status:e.estado}},
  ...opciones
 });
 return {e,emisor};
}
test("envío de transferencia: ruta de autorización separada y contenido opaco",async()=>{
 const {e,emisor}=entorno();const r=await emisor.notificar({...veh,nombre:"privado",matricula:"0000ZZZ",mensaje:"privado"});
 assert.equal(r.aceptado,true);assert.equal(e.peticiones.length,1);assert.deepEqual(e.llamadas,["transferencia","dispositivo transferencia"]);
 assert.deepEqual(e.payloads[0].payload,{tipo:"vehiculo_transferido",id:createHash("sha256").update(veh.clave).digest("base64url")});
 assert.equal(e.payloads[0].opts.TTL,300);assert.equal(e.peticiones[0].init.redirect,"error");assert.equal(e.payloads[0].opts.topic,undefined);
});
test("el aviso laboral de segundo intento conserva autorización y clave",async()=>{
 const {e,emisor}=entorno({habilitarVehiculos:false});assert.equal((await emisor.notificar(laboral)).aceptado,true);
 assert.deepEqual(e.llamadas,["laboral","dispositivo laboral"]);assert.equal(e.payloads[0].payload.id,createHash("sha256").update(laboral.clave).digest("base64url"));
});
test("vehículos y envío general desactivados bloquean antes de consultar cuentas",async()=>{
 for(const opciones of [{habilitarVehiculos:undefined},{habilitarVehiculos:false},{habilitado:false}]){
 const {e,emisor}=entorno(opciones);assert.equal((await emisor.notificar(veh)).aceptado,false);assert.equal(e.llamadas.length,0);assert.equal(e.peticiones.length,0);}
});
test("no arranca la opción de vehículos sin los dos verificadores específicos",()=>{
 for(const opciones of [{autorizarTransferencia:null},{autorizarDispositivoTransferencia:null}])assert.throws(()=>entorno(opciones),/sin configurar/);
});
test("operación, fecha, intento y clave inválidos nunca llegan al emisor",async()=>{
 for(const cambio of [{operacion_id:"x"},{operacion_id:uuid(4)},{fecha:"2026-02-31"},{intento:2},{clave:"x"},{usuario_id:uuid(8)},{empresa_id:"otra"}]){
 const {e,emisor}=entorno();await assert.rejects(()=>emisor.notificar({...veh,...cambio}));assert.equal(e.llamadas.length,0);}
});
test("cuenta ajena, sin verificar o revocada no recibe nada",async()=>{
 for(const cuenta of [null,{...p,verificado:false},{...p,usuario_id:uuid(8)},{...p,empresa_id:"otra"}]){
 const {e,emisor}=entorno();e.cuenta=cuenta;assert.equal((await emisor.notificar(veh)).aceptado,false);assert.equal(e.peticiones.length,0);}
 const {e,emisor}=entorno();e.permitido=false;assert.equal((await emisor.notificar(veh)).aceptado,false);assert.equal(e.peticiones.length,0);
});
test("resultado incierto no se reenvía; suscripción caducada se revoca",async()=>{
 for(const [estado,esperado] of [[503,"incierto"],[410,"revocar"]]){
 const {e,emisor}=entorno();e.estado=estado;const r=await emisor.notificar(veh);assert.equal(e.peticiones.length,1);assert.equal(r.aceptado,false);
 if(esperado==="incierto")assert.equal(r.inciertos,1);else assert.ok(e.llamadas.includes("revocar"));}
});
test("cada operación tiene identificador opaco distinto y un reintento conserva el suyo",async()=>{
 const {e,emisor}=entorno();const op2=uuid(4),v2={...veh,operacion_id:op2,clave:JSON.stringify([p.empresa_id,p.usuario_id,"vehiculo_transferido",op2])};
 await emisor.notificar(veh);await emisor.notificar(v2);await emisor.notificar(veh);
 assert.notEqual(e.payloads[0].payload.id,e.payloads[1].payload.id);assert.equal(e.payloads[0].payload.id,e.payloads[2].payload.id);
});
