import test from "node:test";
import assert from "node:assert/strict";
import {confirmarJornada,confirmarFichaje} from "../../src/core/fichaje_sync_identidad.mjs";
const J="00000000-0000-4000-8000-000000000001",F="00000000-0000-4000-8000-000000000002",F2="00000000-0000-4000-8000-000000000003";
const U="usuario-ficticio",fecha="2026-11-28",hora="2026-11-28T07:00:00Z";
const jornada={operacion_id:J,usuario_id:U,fecha,entrada:hora,estado:"abierta"};
const fichaje={operacion_id:F,usuario_id:U,tipo:"entrada",created_at:hora};
function entorno(){
 const js=new Map(),fs=new Map(),estado={perderJ:false,perderF:false,lecturaFalla:false,enviosJ:0,enviosF:0};
 return {js,fs,estado,transport:{
 async buscarJornada(op){if(estado.lecturaFalla)throw Error("network");return js.get(op)??null;},
 async buscarFichaje(op){return fs.get(op)??null;},
 async insertarJornada(p){estado.enviosJ++;if(js.has(p.operacion_id))throw Error("unique");const row={...p,id:"9007199254740993"};js.set(p.operacion_id,row);if(estado.perderJ)throw Error("network");return row;},
 async insertarFichaje(p){estado.enviosF++;if(fs.has(p.operacion_id))throw Error("unique");const row={...p,id:String(fs.size+1)};fs.set(p.operacion_id,row);if(estado.perderF)throw Error("network");return row;}
 }};
}
test("resuelve bigint real sin redondear y conserva fecha original",async()=>{
 const e=entorno();const j=await confirmarJornada(e.transport,jornada,U);
 assert.equal(j.id,"9007199254740993");await confirmarFichaje(e.transport,fichaje,jornada,U);
 assert.equal(e.fs.get(F).jornada_id,j.id);assert.equal(e.fs.get(F).created_at,hora);
});
test("respuesta perdida tras crear jornada y fichaje se recupera sin duplicar",async()=>{
 const e=entorno();e.estado.perderJ=e.estado.perderF=true;
 assert.equal((await confirmarJornada(e.transport,jornada,U)).recuperado,true);
 assert.equal((await confirmarFichaje(e.transport,fichaje,jornada,U)).recuperado,true);
 await confirmarJornada(e.transport,jornada,U);await confirmarFichaje(e.transport,fichaje,jornada,U);
 assert.equal(e.estado.enviosJ,1);assert.equal(e.estado.enviosF,1);
});
test("jornada sin confirmar impide enviar un fichaje dependiente",async()=>{
 const e=entorno();await assert.rejects(confirmarFichaje(e.transport,fichaje,jornada,U),{codigo:"ZX_JORNADA_PENDIENTE"});
 assert.equal(e.estado.enviosF,0);
});
test("una jornada de otro usuario o de otra fecha no se reutiliza",async()=>{
 const e=entorno();e.js.set(J,{...jornada,id:"5",usuario_id:"otro"});
 await assert.rejects(confirmarFichaje(e.transport,fichaje,jornada,U),{codigo:"ZX_CONFLICTO_IDENTIDAD"});
 e.js.set(J,{...jornada,id:"5",fecha:"2026-11-27"});
 await assert.rejects(confirmarFichaje(e.transport,fichaje,jornada,U),{codigo:"ZX_CONFLICTO_JORNADA"});
 assert.equal(e.estado.enviosF,0);
});
test("una respuesta con bigint numérico no exacto se rechaza",async()=>{
 const e=entorno();e.js.set(J,{...jornada,id:9007199254740992});
 await assert.rejects(confirmarJornada(e.transport,jornada,U),{codigo:"ZX_ID_INVALIDO"});
});
test("un fichaje distinto no se acepta como confirmación",async()=>{
 const e=entorno();await confirmarJornada(e.transport,jornada,U);
 e.fs.set(F,{...fichaje,id:"5",jornada_id:"9007199254740993",tipo:"salida"});
 await assert.rejects(confirmarFichaje(e.transport,fichaje,jornada,U),{codigo:"ZX_CONFLICTO_FICHAJE"});
 assert.equal(e.estado.enviosF,0);
});
test("error de lectura no provoca una nueva escritura a ciegas",async()=>{
 const e=entorno();e.estado.lecturaFalla=true;await assert.rejects(confirmarJornada(e.transport,jornada,U),/network/);assert.equal(e.estado.enviosJ,0);
});
test("una operación distinta de comida conserva el vínculo y hora",async()=>{
 const e=entorno();await confirmarJornada(e.transport,jornada,U);await confirmarFichaje(e.transport,fichaje,jornada,U);
 const comida={...fichaje,operacion_id:F2,tipo:"inicio_comida",created_at:"2026-11-28T13:00:00Z"};
 await confirmarFichaje(e.transport,comida,jornada,U);assert.equal(e.fs.size,2);assert.equal(e.fs.get(F2).created_at,comida.created_at);
});
test("identificadores locales y usuario incorrecto no llegan al transporte",async()=>{
 const e=entorno();await assert.rejects(confirmarJornada(e.transport,{...jornada,id:"local"},U),{codigo:"ZX_ID_LOCAL"});
 await assert.rejects(confirmarJornada(e.transport,jornada,"otro"),{codigo:"ZX_JORNADA_INVALIDA"});
 await assert.rejects(confirmarFichaje(e.transport,{...fichaje,jornada_id:"local"},jornada,U),{codigo:"ZX_ID_LOCAL"});
 assert.equal(e.estado.enviosJ,0);assert.equal(e.estado.enviosF,0);
});
test("si se pierde respuesta sin persistencia remota no hay confirmación",async()=>{
 const e=entorno();e.transport.insertarJornada=async()=>{throw Error("network");};
 await assert.rejects(confirmarJornada(e.transport,jornada,U),/network/);
 e.transport.insertarJornada=async()=>null;
 await assert.rejects(confirmarJornada(e.transport,jornada,U),{codigo:"ZX_CONFIRMACION_PENDIENTE"});
});
