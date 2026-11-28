import test from "node:test";
import assert from "node:assert/strict";
import {prepararMovimiento,reconstruirEstado} from "../../src/core/fichaje_offline_estado.mjs";
const J="00000000-0000-4000-8000-000000000001",U="ficticio";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const evento=(tipo,n,hora)=>({operacion_id:uuid(n),jornada_operacion_id:J,usuario_id:U,tipo,created_at:"2026-11-28T"+hora+":00Z"});
const entrada=evento("entrada",2,"07:00");
const ejecutar=(eventos,accion,autorizada=true)=>prepararMovimiento({eventos,usuarioActual:U,jornadaOperacion:J,accion,entradaAutorizada:autorizada});
test("jornada completa conserva movimientos y horas originales",()=>{
 const lista=[];const acciones=[entrada,evento("inicio_descanso",3,"09:00"),evento("fin_descanso",4,"09:15"),evento("inicio_comida",5,"13:00"),evento("fin_comida",6,"14:00"),evento("salida",7,"16:15")];
 const estados=["dentro","descanso","dentro","comida","dentro","fuera"];
 acciones.forEach((a,i)=>{const r=ejecutar(lista,a);assert.equal(r.estado,estados[i]);assert.deepEqual(r.evento,a);lista.push(r.evento);});
 assert.equal(reconstruirEstado(lista,U,J).cerrada,true);
});
test("entrada no verificada se rechaza sin asumir ocho horas",()=>assert.throws(()=>ejecutar([],entrada,false),{codigo:"ZX_ENTRADA_NO_VERIFICADA"}));
test("no inicia dos entradas ni sale durante una pausa",()=>{
 assert.throws(()=>ejecutar([entrada],evento("entrada",3,"08:00")),{codigo:"ZX_TRANSICION_INVALIDA"});
 for(const tipo of ["inicio_descanso","inicio_comida"]){assert.throws(()=>ejecutar([entrada,evento(tipo,3,"09:00")],evento("salida",4,"10:00")),{codigo:"ZX_TRANSICION_INVALIDA"});}
});
test("no finaliza descanso o comida inexistentes",()=>{for(const tipo of ["fin_descanso","fin_comida"])assert.throws(()=>ejecutar([entrada],evento(tipo,3,"09:00")),{codigo:"ZX_TRANSICION_INVALIDA"});});
test("reintento exacto recupera el registro sin crear otro",()=>{const r=ejecutar([entrada],entrada);assert.equal(r.repetido,true);assert.equal(r.evento,entrada);assert.equal(r.estado,"dentro");});
test("reintento con hora distinta se rechaza",()=>assert.throws(()=>ejecutar([entrada],{...entrada,created_at:"2026-11-28T07:01:00Z"}),{codigo:"ZX_CONFLICTO_OPERACION"}));
test("jornada cerrada no recibe nuevos movimientos",()=>assert.throws(()=>ejecutar([entrada,evento("salida",3,"16:00")],evento("entrada",4,"17:00")),{codigo:"ZX_JORNADA_CERRADA"}));
test("historial de otro usuario o jornada se rechaza",()=>{
 assert.throws(()=>ejecutar([{...entrada,usuario_id:"otro"}],evento("salida",3,"16:00")),{codigo:"ZX_CONFLICTO_IDENTIDAD"});
 assert.throws(()=>ejecutar([entrada],{...evento("salida",3,"16:00"),jornada_operacion_id:uuid(20)}),{codigo:"ZX_CONFLICTO_IDENTIDAD"});
});
test("retroceso de reloj no altera fecha ni orden",()=>assert.throws(()=>ejecutar([entrada],evento("salida",3,"06:00")),{codigo:"ZX_RELOJ_INVALIDO"}));
test("historial incompleto o repetido no se considera fiable",()=>{
 assert.throws(()=>reconstruirEstado(null,U,J),{codigo:"ZX_HISTORIAL_INVALIDO"});
 assert.throws(()=>reconstruirEstado([entrada,entrada],U,J),{codigo:"ZX_HISTORIAL_INVALIDO"});
 assert.throws(()=>reconstruirEstado([evento("salida",3,"16:00")],U,J),{codigo:"ZX_TRANSICION_INVALIDA"});
});
