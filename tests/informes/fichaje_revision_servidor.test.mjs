import test from "node:test";
import assert from "node:assert/strict";
import {crearRevisionImportacionLocal} from "../../server/fichaje/revisar_importacion_local.mjs";
const u=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const piloto={usuario_id:u(1),propietario:u(2),empresa_id:"empresa-ficticia",inicio:"2026-11-30"};
const {inicio,...v}=piloto;
const i={...v,verificado:true};
const jornada=(n,fecha)=>({id:u(n),fecha,festivo:false,eventos:[{id:u(n+1),tipo:"entrada",fecha:fecha+"T07:00:00.000Z"},{id:u(n+2),tipo:"salida",fecha:fecha+"T16:30:00.000Z"}]});
const copia=JSON.stringify({version:1,zona:"Europe/Madrid",origen:"zx_fichaje_local_provisional",exportado_en:"2026-12-02T18:00:00.000Z",jornadas:[jornada(3,"2026-11-30"),jornada(6,"2026-12-01")]});
const solicitud={copias:[copia],desde:"2026-11-30",hasta:"2026-12-01"};
function entorno(cambio={},opts={}){
 const e={auth:0,consultas:[],condiciones:[],identidad:i,revocarEn:0,resultado:null,...cambio};
 const revisar=crearRevisionImportacionLocal({habilitado:true,piloto,reloj:()=>"2026-12-03T10:00:00.000Z",
 autenticar:async()=>{e.auth++;return e.auth===e.revocarEn?null:e.identidad;},
 pool:{async query(q,args){e.consultas.push(args);return {rows:[{completo:true,colisionExterna:false,jornadas:[],fichajes:[],horasExtra:[]}]}}},
 leerCondiciones:async p=>{e.condiciones.push(p);return e.resultado??{usuario_id:i.usuario_id,empresa_id:i.empresa_id,dias:p.fechas.map(fecha=>({fecha,verificado:true,condiciones:{festivo:false,objetivoSeg:28800,precioCentimos:1500}}))};},...opts});
 return {e,revisar};
}
test("desactivado no llama Auth ni DB",async()=>{const {e,revisar}=entorno({}, {habilitado:false});await assert.rejects(()=>revisar("token",solicitud));assert.equal(e.auth,0);});
test("piloto exacto y días seleccionados",async()=>{const {e,revisar}=entorno();const r=await revisar("token",{...solicitud,desde:"2026-12-01"});assert.equal(r.dias.length,1);assert.equal(r.dias[0].fecha,"2026-12-01");assert.equal(r.dias[0].accion,"preparar");assert.equal(r.dias[0].importeCentimos,2250);assert.deepEqual(e.condiciones[0].fechas,["2026-12-01"]);assert.equal(e.consultas.length,1);});
test("propietario distinto no llega al proveedor",async()=>{const {e,revisar}=entorno({identidad:{...i,propietario:u(99)}});await assert.rejects(()=>revisar("token",solicitud));assert.equal(e.condiciones.length,0);});
test("no acepta identidad ni tarifas del navegador",async()=>{const {e,revisar}=entorno();await assert.rejects(()=>revisar("token",{...solicitud,precio:1}));await assert.rejects(()=>revisar("token",{...solicitud,usuario_id:u(99)}));assert.equal(e.consultas.length,0);});
test("permiso revocado tras leer condiciones",async()=>{const {e,revisar}=entorno({revocarEn:2});await assert.rejects(()=>revisar("token",solicitud));assert.equal(e.consultas.length,0);});
test("permiso revocado después de leer un día",async()=>{const {e,revisar}=entorno({revocarEn:4});await assert.rejects(()=>revisar("token",solicitud));assert.equal(e.consultas.length,1);});
test("permiso revocado al devolver resultado",async()=>{const {revisar}=entorno({revocarEn:7});await assert.rejects(()=>revisar("token",solicitud));});
test("no mezcla condiciones de otra empresa",async()=>{const {e,revisar}=entorno({resultado:{usuario_id:i.usuario_id,empresa_id:"otra",dias:[]}});await assert.rejects(()=>revisar("token",solicitud));assert.equal(e.consultas.length,0);});
test("condiciones no verificadas nunca preparan importes",async()=>{const {e,revisar}=entorno({resultado:{usuario_id:i.usuario_id,empresa_id:i.empresa_id,dias:[{fecha:"2026-11-30",verificado:false,condiciones:null},{fecha:"2026-12-01",verificado:false,condiciones:null}]}});const r=await revisar("token",solicitud);assert.equal(r.dias.every(d=>d.accion==="revisar"&&d.importeCentimos===null),true);assert.equal(e.consultas.length,0);});
test("fechas fuera del intervalo y más de 31 días rechazados",async()=>{const {e,revisar}=entorno();for(const s of [{...solicitud,desde:"2026-11-29"},{...solicitud,hasta:"2027-01-03"},{...solicitud,desde:"2026-12-02",hasta:"2026-12-03"}])await assert.rejects(()=>revisar("token",s));assert.equal(e.consultas.length,0);});
test("la revisión no tiene ninguna escritura",async()=>{const {e,revisar}=entorno();const r=await revisar("token",solicitud);assert.equal(r.soloRevision,true);assert.equal(e.consultas.length,2);});
