import test from "node:test";
import assert from "node:assert/strict";
import {createECDH} from "node:crypto";
import {validarEndpoint,validarSuscripcion,crearServicioDispositivos,crearAlmacenDispositivos} from "../../server/informes/dispositivos.mjs";
const ec=createECDH("prime256v1");ec.generateKeys();
const key=ec.getPublicKey().toString("base64url"),auth=Buffer.alloc(16,7).toString("base64url");
const endpoint="https://web.push.apple.com/prueba-ficticia";
const s={endpoint,keys:{p256dh:key,auth},expirationTime:null};
const A={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"a"};
const B={...A,propietario:"00000000-0000-4000-8000-000000000003",usuario_id:"00000000-0000-4000-8000-000000000004"};
const now=Date.parse("2026-11-27T18:00:00Z");
function entorno(habilitado=true){
 const rows=new Map(),calls=[];
 const propio=(p,r)=>r&&p.propietario===r.propietario&&p.usuario_id===r.usuario_id&&p.empresa_id===r.empresa_id;
 const almacen={async guardar(p,s){calls.push("guardar");const r=rows.get(s.endpoint);if(r&&!propio(p,r))return false;rows.set(s.endpoint,{...p,...s,activa:true});return true;},async revocar(p,ep){calls.push("revocar");const r=rows.get(ep);if(!propio(p,r))return false;r.activa=false;return true;}};
 const api=crearServicioDispositivos({autenticar:async c=>c==="a"?A:c==="b"?B:null,almacen,clavePublica:key,habilitado,reloj:()=>now});
 return {api,rows,calls};
}
test("01 servicios permitidos",()=>{
 for(const v of [endpoint,"https://fcm.googleapis.com/fcm/send/prueba","https://updates.push.services.mozilla.com/wpush/v2/prueba"])assert.equal(validarEndpoint(v),v);
});
test("02 destinos internos y dominios engañosos bloqueados",()=>{
 for(const v of ["https://127.0.0.1/prueba","https://web.push.apple.com.otro.invalid/prueba","https://otro.invalid/prueba","http://web.push.apple.com/prueba","https://web.push.apple.com:444/prueba","https://web.push.apple.com@otro.invalid/prueba","https://web.push.apple.com/prueba#fragmento"])assert.throws(()=>validarEndpoint(v));
});
test("03 suscripción conserva claves válidas y fecha de vencimiento",()=>{
 const r=validarSuscripcion(s,now);assert.equal(r.p256dh,key);assert.equal(r.auth_secret,auth);assert.equal(Date.parse(r.vence_en),now+30*86400000);
});
test("04 clave de curva inválida y secreto incorrecto rechazados",()=>{
 assert.throws(()=>validarSuscripcion({...s,keys:{p256dh:Buffer.concat([Buffer.from([4]),Buffer.alloc(64)]).toString("base64url"),auth}},now));
 assert.throws(()=>validarSuscripcion({...s,keys:{p256dh:key,auth:"falso"}},now));
});
test("05 caducidad anterior respetada",()=>{
 assert.throws(()=>validarSuscripcion({...s,expirationTime:now},now));
 assert.equal(Date.parse(validarSuscripcion({...s,expirationTime:now+60000},now).vence_en),now+60000);
});
test("06 configuración no contiene claves privadas",async()=>{
 const e=entorno();const r=await e.api.configuracion("a");assert.deepEqual(r,{habilitado:true,usuario_id:A.usuario_id,empresa_id:A.empresa_id,clave_publica:key});
});
test("07 no registra con identidad sin verificar",async()=>{
 const e=entorno();await assert.rejects(e.api.registrar("falso",{suscripcion:s}),/Identidad/);assert.equal(e.calls.length,0);
});
test("08 desactivado no registra",async()=>{
 const e=entorno(false);assert.equal((await e.api.configuracion("a")).habilitado,false);await assert.rejects(e.api.registrar("a",{suscripcion:s}),/desactivado/);
});
test("09 registro y renovación del mismo trabajador",async()=>{
 const e=entorno();await e.api.registrar("a",{suscripcion:s,usuario_id:B.usuario_id});await e.api.registrar("a",{suscripcion:s});assert.equal(e.rows.size,1);assert.equal(e.rows.get(endpoint).usuario_id,A.usuario_id);
});
test("10 otro trabajador no reasigna dispositivo",async()=>{
 const e=entorno();await e.api.registrar("a",{suscripcion:s});await assert.rejects(e.api.registrar("b",{suscripcion:s}),/cuenta anterior/);assert.equal(e.rows.get(endpoint).propietario,A.propietario);
});
test("11 otro trabajador no revoca dispositivo",async()=>{
 const e=entorno();await e.api.registrar("a",{suscripcion:s});await assert.rejects(e.api.revocar("b",{endpoint}),/no disponible/);assert.equal(e.rows.get(endpoint).activa,true);
});
test("12 baja propia y renovación posterior",async()=>{
 const e=entorno();await e.api.registrar("a",{suscripcion:s});assert.equal((await e.api.revocar("a",{endpoint})).ok,true);assert.equal(e.rows.get(endpoint).activa,false);await e.api.registrar("a",{suscripcion:s});assert.equal(e.rows.get(endpoint).activa,true);
});
test("13 consultas parametrizadas y filtradas por propietario",async()=>{
 const calls=[];const a=crearAlmacenDispositivos({async query(sql,p){calls.push({sql,p});return {rowCount:1,rows:[{endpoint,p256dh:key,auth_secret:auth}]};}});
 assert.equal(await a.guardar(A,validarSuscripcion(s,now)),true);assert.ok(calls[0].sql.includes("propietario=excluded.propietario"));assert.equal(calls[0].p[1],A.propietario);
 assert.equal(await a.revocar(A,endpoint),true);assert.ok(calls[1].sql.includes("usuario_id=$3"));assert.deepEqual(calls[1].p,[endpoint,A.propietario,A.usuario_id,A.empresa_id]);
 assert.deepEqual(await a.listarActivas(A),[s].map(x=>({endpoint:x.endpoint,keys:x.keys})));assert.ok(calls[2].sql.includes("vence_en>clock_timestamp()"));
});

test("14 puntos P-256 válidos de Node y coordenadas fuera del campo",()=>{
 for(let i=0;i<32;i++){const c=createECDH("prime256v1");c.generateKeys();const p=c.getPublicKey().toString("base64url");assert.equal(validarSuscripcion({...s,keys:{p256dh:p,auth}},now).p256dh,p);}
 const fuera=Buffer.concat([Buffer.from([4]),Buffer.alloc(32,255),Buffer.alloc(32,1)]).toString("base64url");
 assert.throws(()=>validarSuscripcion({...s,keys:{p256dh:fuera,auth}},now));
});
