import test from "node:test";
import assert from "node:assert/strict";
import {crearLecturaImportacionLocal} from "../../server/fichaje/leer_importacion_local.mjs";
const uuid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const identidad={verificado:true,usuario_id:uuid(1),empresa_id:"e",propietario:uuid(2)};
const p={identidad,fecha:"2026-11-30",operaciones:[uuid(3),uuid(4)]};
const fila={completo:true,colisionExterna:false,jornadas:[],fichajes:[],horasExtra:[]};
function entorno(cambio={}){
 const e={llamadas:[],auth:0,identidad,resultado:{rows:[fila]},...cambio};
 const leer=crearLecturaImportacionLocal({credencial:"ficticia",pool:{async query(q,args){e.llamadas.push({q,args});return e.resultado;}},autenticar:async()=>{e.auth++;return e.auth===2&&e.revocar?null:e.identidad;}});
 return {e,leer};
}
test("lectura autorizada y parámetros exactos",async()=>{const {e,leer}=entorno();const r=await leer(p);assert.equal(r.completo,true);assert.equal(e.auth,2);assert.deepEqual(e.llamadas[0].args,[identidad.usuario_id,"e",p.fecha,p.operaciones]);});
test("identidad distinta no consulta",async()=>{const {e,leer}=entorno();await assert.rejects(()=>leer({...p,identidad:{...identidad,empresa_id:"otra"}}));assert.equal(e.llamadas.length,0);});
test("sesión revocada no devuelve filas",async()=>{const {leer}=entorno({revocar:true});await assert.rejects(()=>leer(p));});
test("operación repetida y fecha imposible rechazadas",async()=>{const {e,leer}=entorno();await assert.rejects(()=>leer({...p,operaciones:[uuid(3),uuid(3)]}));await assert.rejects(()=>leer({...p,fecha:"2026-02-30"}));assert.equal(e.llamadas.length,0);});
test("colisión no devuelve datos",async()=>{const {leer}=entorno({resultado:{rows:[{...fila,colisionExterna:true,jornadas:[{usuario_id:identidad.usuario_id,id:"3"}]}]}});const r=await leer(p);assert.equal(r.colisionExterna,true);assert.equal(r.jornadas.length,0);});
test("lectura incoherente no devuelve datos ajenos",async()=>{const {leer}=entorno({resultado:{rows:[{...fila,fichajes:[{usuario_id:uuid(99)}]}]}});const r=await leer(p);assert.equal(r.completo,false);assert.equal(r.fichajes.length,0);});
test("lectura incompleta o arrays inválidos bloqueados",async()=>{for(const r of [{...fila,completo:false},{...fila,jornadas:null},{...fila,horasExtra:Array.from({length:1001},()=>({usuario_id:identidad.usuario_id}))}]){const {leer}=entorno({resultado:{rows:[r]}});assert.equal((await leer(p)).completo,false);}});
test("no hay respuesta inequívoca",async()=>{for(const rows of [[],[fila,fila]]){const {leer}=entorno({resultado:{rows}});await assert.rejects(()=>leer(p));}});
