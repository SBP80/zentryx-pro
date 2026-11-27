import test from "node:test";
import assert from "node:assert/strict";
import {leerDestinatariosJSON,crearDestinatariosInformes,crearLecturaReservaDestinatarios} from "../../server/informes/destinatarios.mjs";
const id="00000000-0000-4000-8000-000000000001";
const usuario_id="00000000-0000-4000-8000-000000000002";
const propietario="00000000-0000-4000-8000-000000000003";
const empresa_id="empresa-prueba";
const correo="prueba@example.invalid";
const numero="+34000000000";
const principal={empresa_id,usuario_id,propietario};
const empresa=()=>({empresa_id,normales:{habilitado:true,destinatario:correo},extras:{habilitado:true,destinatario:numero,consentimiento:true}});
function entorno(){
 let lista=[empresa()],r={id,estado:"enviando",tipo:"normales",destinatario:correo,...principal};
 const api=crearDestinatariosInformes({leerConfiguracion:async()=>JSON.stringify(lista),leerReserva:async()=>r});
 return {api,configurar:x=>{lista=x;},reserva:x=>{r=x;}};
}
test("01 configuración válida por canal",async()=>{
 const e=entorno();assert.equal(await e.api.resolverDestino(principal,"normales"),correo);
 assert.equal(await e.api.resolverDestino(principal,"extras"),numero);
});
test("02 otra empresa no recibe destino",async()=>{
 const e=entorno();assert.equal(await e.api.resolverDestino({...principal,empresa_id:"otra"},"normales"),null);
});
test("03 no acepta identidad local sin UUID",async()=>{
 const e=entorno();assert.equal(await e.api.resolverDestino({empresa_id},"normales"),null);
});
test("04 empresa duplicada invalida configuración",()=>{
 assert.equal(leerDestinatariosJSON(JSON.stringify([empresa(),empresa()])),null);
});
test("05 canal desactivado o ausente no envía",async()=>{
 const e=entorno();e.configurar([{empresa_id,normales:{habilitado:false}}]);
 assert.equal(await e.api.resolverDestino(principal,"normales"),null);
 assert.equal(await e.api.resolverDestino(principal,"extras"),null);
});
test("06 WhatsApp exige consentimiento registrado",async()=>{
 const e=entorno(),c=empresa();c.extras.consentimiento=false;e.configurar([c]);
 assert.equal(await e.api.resolverDestino(principal,"extras"),null);
});
test("07 correo múltiple, teléfono inválido o JSON corrupto se rechazan",()=>{
 const c=empresa();c.normales.destinatario="a@example.invalid,b@example.invalid";
 assert.equal(leerDestinatariosJSON(JSON.stringify([c])),null);
 const d=empresa();d.extras.destinatario="600000000";
 assert.equal(leerDestinatariosJSON(JSON.stringify([d])),null);
 assert.equal(leerDestinatariosJSON("{"),null);
});
test("08 reserva válida y destino coincidente",async()=>{
 const e=entorno();assert.equal(await e.api.autorizar({tipo:"normales",destinatario:correo,idempotencia:id}),true);
});
test("09 reserva inexistente o no enviando",async()=>{
 const e=entorno();e.reserva(null);
 assert.equal(await e.api.autorizar({tipo:"normales",destinatario:correo,idempotencia:id}),false);
 e.reserva({id,...principal,tipo:"normales",estado:"preparado",destinatario:correo});
 assert.equal(await e.api.autorizar({tipo:"normales",destinatario:correo,idempotencia:id}),false);
});
test("10 no permite modificar el destinatario desde la solicitud",async()=>{
 const e=entorno();assert.equal(await e.api.autorizar({tipo:"normales",destinatario:"otro@example.invalid",idempotencia:id}),false);
});
test("11 cambio de destinatario tras reservar impide enviar",async()=>{
 const e=entorno(),c=empresa();c.normales.destinatario="otro@example.invalid";e.configurar([c]);
 assert.equal(await e.api.autorizar({tipo:"normales",destinatario:correo,idempotencia:id}),false);
});
test("12 consentimiento revocado después de preparar WhatsApp",async()=>{
 const e=entorno();e.reserva({id,...principal,tipo:"extras",estado:"enviando",destinatario:numero});
 const p={tipo:"extras",destinatario:numero,idempotencia:id};assert.equal(await e.api.autorizar(p),true);
 const c=empresa();c.extras.consentimiento=false;e.configurar([c]);assert.equal(await e.api.autorizar(p),false);
});
test("13 no mezcla canales",async()=>{
 const e=entorno();assert.equal(await e.api.autorizar({tipo:"extras",destinatario:correo,idempotencia:id}),false);
});
test("14 consulta de reserva parametrizada, sin obtener el PDF",async()=>{
 const llamadas=[],leer=crearLecturaReservaDestinatarios({async query(sql,p){llamadas.push({sql,p});return {rows:[{id}]};}});
 assert.deepEqual(await leer(id),{id});assert.deepEqual(llamadas[0].p,[id]);
 assert.ok(llamadas[0].sql.includes("estado='enviando'"));assert.ok(!llamadas[0].sql.includes("pdf"));
 assert.equal(await leer("no valido"),null);assert.equal(llamadas.length,1);
});
test("15 falta configuración bloquea el servicio",()=>{
 assert.throws(()=>crearDestinatariosInformes({}),/sin configurar/);
});
