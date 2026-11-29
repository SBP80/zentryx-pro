// Horas extra V3091: sincronización real, datos y respuestas simulados.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/modules/horas_extra.js",import.meta.url),"utf8");
const codigo=src.replace(/\}\)\(\);\s*$/,"window.prueba={sincronizarDesdeJornadas};})();");
const jornada={id:1,usuario_id:"a",usuario:"a",nombre:"Prueba",fecha:"2026-11-27",minutos_extra:90,config_precio_extra:22,es_festivo:false};
const registro={id:"reg",jornada_id:"1",usuario_id:"a",estado:"pendiente",precio_hora:18,importe:18,minutos:60};
function entorno(cambio={}){
 const e={jornadas:[jornada],registros:[{...registro}],escrituras:[],antesActualizar:null,antesInsertar:null,...cambio};
 const sesion={id:"a",empresa_id:"e",session_id:"s1",rol:"Operario",usuario:"a"};
 const window={ZENTRYX_sessionValid:()=>true,ZENTRYX_readSession:()=>sesion,ZENTRYX:{puede:()=>true}};
 window.sb={from(tabla){
  let filtros=[],modo="select",datos,limite=Infinity;
  const q={select(){return q},gt(){return q},order(){return q},eq(k,v){filtros.push([k,v]);return q},limit(n){limite=n;return q},
   update(v){modo="update";datos=v;return q},insert(v){modo="insert";datos=v;return q},
   then(resolve,reject){return Promise.resolve().then(()=>{
    if(tabla==="jornadas")return {data:e.jornadas};
    if(tabla!=="horas_extra_pro")throw Error("Tabla inesperada");
    if(modo==="select")return {data:e.registros.filter(r=>filtros.every(([k,v])=>String(r[k])===String(v))).slice(0,limite).map(r=>({...r}))};
    if(modo==="update"){
     e.antesActualizar?.();
     e.escrituras.push({modo,filtros,datos});
     for(const r of e.registros)if(filtros.every(([k,v])=>String(r[k])===String(v)))Object.assign(r,datos);
     return {error:null};
    }
    e.antesInsertar?.();e.escrituras.push({modo,datos});
    if(e.registros.some(r=>r.jornada_id===datos[0].jornada_id))return {error:{code:"23505"}};
    e.registros.push({...datos[0],id:"nuevo"});return {error:null};
   }).then(resolve,reject);}
  };return q;
 }};
 const document={getElementById:()=>null,body:{style:{}}},navigator={onLine:true};
 runInNewContext(codigo,{window,document,navigator,localStorage:{getItem:k=>k==="zentryx_session"?JSON.stringify(sesion):null},console});
 return {e,sync:window.prueba.sincronizarDesdeJornadas};
}
test("conserva tarifa histórica al recalcular minutos e importe",async()=>{const {e,sync}=entorno();await sync();assert.equal(e.registros[0].precio_hora,18);assert.equal(e.registros[0].minutos,90);assert.equal(e.registros[0].importe,27);});
test("no modifica pagadas, cobradas ni estados desconocidos",async()=>{for(const estado of ["pagada","cobrada","cobrada_trabajador","desconocido",null]){const {e,sync}=entorno({registros:[{...registro,estado}]});await sync();assert.equal(e.escrituras.length,0);assert.equal(e.registros[0].importe,18);}});
test("pago entre lectura y escritura conserva importe anterior",async()=>{const {e,sync}=entorno();e.antesActualizar=()=>{e.registros[0].estado="pagada";};await sync();assert.equal(e.registros[0].importe,18);assert.equal(e.registros[0].estado,"pagada");assert.ok(e.escrituras[0].filtros.some(([k,v])=>k==="estado"&&v==="pendiente"));});
test("cambio de propietario después de lectura no modifica la fila",async()=>{const {e,sync}=entorno();e.antesActualizar=()=>{e.registros[0].usuario_id="b";};await sync();assert.equal(e.registros[0].importe,18);});
test("registro ajeno o varias filas de una jornada no se modifican",async()=>{for(const registros of [[{...registro,usuario_id:"b"}],[{...registro},{...registro,id:"otro"}]]){const {e,sync}=entorno({registros});await sync();assert.equal(e.escrituras.length,0);}});
test("inserción normal utiliza tarifa de la jornada y empieza pendiente",async()=>{const {e,sync}=entorno({registros:[]});await sync();assert.equal(e.registros.length,1);assert.equal(e.registros[0].precio_hora,22);assert.equal(e.registros[0].importe,33);assert.equal(e.registros[0].estado,"pendiente");});
test("conflicto único de inserción no sobrescribe registro concurrente",async()=>{const {e,sync}=entorno({registros:[]});e.antesInsertar=()=>e.registros.push({...registro,estado:"pagada"});await sync();assert.equal(e.registros.length,1);assert.equal(e.registros[0].importe,18);assert.equal(e.registros[0].estado,"pagada");assert.equal(e.escrituras.length,1);});
test("jornada de otro trabajador o minutos inválidos no generan escrituras",async()=>{const {e,sync}=entorno({jornadas:[{...jornada,usuario_id:"b"},{...jornada,minutos_extra:"invalido"},{...jornada,minutos_extra:1.5}]});await sync();assert.equal(e.escrituras.length,0);});
