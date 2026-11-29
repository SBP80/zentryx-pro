import test from "node:test";
import assert from "node:assert/strict";
import {crearImportacionLocal,Q_PROTECCION,Q_TRABAJADOR} from "../../server/fichaje/importar_local.mjs";
import {Q_DIA} from "../../server/fichaje/leer_importacion_local.mjs";
import {planImportacionLocal} from "../../server/fichaje/plan_importacion_local.mjs";
import {crearServiciosImportacionLocal} from "../../server/fichaje/servicios_importacion_local.mjs";
import {Q_CONDICIONES} from "../../server/fichaje/condiciones_importacion.mjs";
const uuid=n=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-11-30",ahora="2026-12-01T10:00:00.000Z";
const piloto={usuario_id:uuid(1),empresa_id:"empresa-ficticia",propietario:uuid(2),inicio:fecha};
const identidad={verificado:true,usuario_id:piloto.usuario_id,empresa_id:piloto.empresa_id,propietario:piloto.propietario};
const trabajador={id:piloto.usuario_id,empresa_id:piloto.empresa_id,usuario:"prueba",nombre:"Prueba"};
const rolPrivado="zx_fichaje_importacion_prueba";
const snapshot={config_dia_semana:"lunes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00",config_hora_salida:"17:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:0,config_comida_max:60,config_jornada_max_horas:10,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:8,config_precio_extra:15,config_precio_extra_nocturna:15,config_precio_extra_festiva:20,config_pais:"ES",config_comunidad:"Prueba",config_provincia:"Prueba",config_localidad:"Prueba",config_convenio:"Prueba"};
const historico={verificado:true,usuario_id:piloto.usuario_id,empresa_id:piloto.empresa_id,fecha,sinAusencias:true,festivo:false,tipoFestivo:null,snapshot};
const copia=JSON.stringify({version:1,zona:"Europe/Madrid",origen:"zx_fichaje_local_provisional",exportado_en:ahora,jornadas:[{id:uuid(3),fecha,festivo:false,eventos:[{id:uuid(4),tipo:"entrada",fecha:fecha+"T07:00:00.000Z"},{id:uuid(5),tipo:"salida",fecha:fecha+"T16:30:00.000Z"}]}]});
const empty={jornadas:[],fichajes:[],horas_extra_pro:[],agenda_eventos:[]};
const clone=x=>JSON.parse(JSON.stringify(x));
const lectura=d=>({completo:true,colisionExterna:false,jornadas:clone(d.jornadas),fichajes:clone(d.fichajes),horasExtra:clone(d.horas_extra_pro)});
async function solicitud(archivo=copia){
 const p=await planImportacionLocal([archivo],{identidad,inicio:fecha,ahora,condiciones:()=>({festivo:false,objetivoSeg:28800,precioCentimos:1500}),leerDia:async()=>({...lectura(empty),usuario_id:identidad.usuario_id,empresa_id:identidad.empresa_id,fecha})});
 return {copias:[archivo],fecha,esperado:clone(p.dias[0])};
}
function entorno(cambio={},config={}){
 const e={db:clone(empty),tmp:null,consultas:[],auth:0,conexiones:0,liberadas:0,identidad,historico,proteccion:{rol:rolPrivado,cerradas:true,limitado:true,operaciones_unicas:true},fallar:null,perderCommit:false,revocar:false,...cambio};
 const condiciones=(rol,args)=>{assert.deepEqual(args,[piloto.usuario_id,piloto.empresa_id,[fecha],ahora,rol]);return [{fecha,revision:1,verificado:e.historico.verificado,sin_ausencias:e.historico.sinAusencias,festivo:e.historico.festivo,tipo_festivo:e.historico.tipoFestivo,snapshot:e.historico.snapshot,tiempo_valido:true,rol}]};
 let n=100;
 const c={async query(sql,args=[]){
  e.consultas.push(sql);
  if(sql.startsWith("BEGIN")){e.tmp=clone(e.db);return {};}
  if(sql==="ROLLBACK"){e.tmp=null;return {};}
  if(sql==="COMMIT"){e.db=e.tmp;e.tmp=null;if(e.perderCommit){e.perderCommit=false;throw Error("conexión perdida después de confirmar");}return {};}
  if(sql.startsWith("SET LOCAL")||sql.includes("pg_advisory_xact_lock"))return {};
  if(sql===Q_PROTECCION)return {rows:[e.proteccion]};
  if(sql===Q_TRABAJADOR)return {rows:[trabajador]};
  if(sql===Q_CONDICIONES)return {rows:condiciones(rolPrivado,args)};
  if(sql===Q_DIA)return {rows:[lectura(e.tmp)]};
  const m=sql.match(/^insert into public\.(\w+)\(([^)]+)\)/);
  if(m){
   if(m[1]===e.fallar||(e.fallarEn&&e.fallarEn.tabla===m[1]&&e.tmp[m[1]].length===e.fallarEn.indice))throw Error("inserción interrumpida");
   const id=["jornadas","fichajes"].includes(m[1])?String(++n):uuid(++n);
   const fila={id,...Object.fromEntries(m[2].split(",").map((k,i)=>[k,args[i]]))};
   e.tmp[m[1]].push(fila);return {rowCount:1,rows:[{id}]};
  }
  const v=sql.match(/^select exists\(select 1 from public\.(\w+) x cross join lateral/);
  if(v){const f=e.tmp[v[1]].find(x=>x.id===args[0]),datos=JSON.parse(args[1]);return {rows:[{coincide:!!f&&Object.entries(datos).every(([k,x])=>JSON.stringify(f[k])===JSON.stringify(x))}]};}
  if(sql.startsWith("select id::text as id from public.horas_extra_pro"))return {rows:e.tmp.horas_extra_pro.filter(x=>x.jornada_id===args[0]).map(x=>({id:x.id}))};
  if(sql.startsWith("select id::text as id from public.agenda_eventos"))return {rows:e.tmp.agenda_eventos.filter(x=>x.origen_id===args[0]).map(x=>({id:x.id}))};
  throw Error("Consulta desconocida");
 },async release(){e.liberadas++;}};
 const autenticar=async()=>{e.auth++;return e.revocar&&e.auth>1?null:e.identidad;};
 const poolImportacion={async connect(){e.conexiones++;return c;}};
 const importar=crearImportacionLocal({habilitado:true,piloto,rolPrivado,pool:poolImportacion,autenticar,leerHistorico:async()=>e.historico,reloj:()=>ahora,...config});
 const poolLectura={async query(q,args){e.consultas.push(q);if(q===Q_CONDICIONES)return {rows:condiciones("zx_fichaje_prueba",args)};if(q===Q_DIA)return {rows:[lectura(e.db)]};throw Error("Consulta de revisión inesperada");}};
 const servicios=()=>crearServiciosImportacionLocal({habilitado:true,refProyecto:"vgjojudvojnhmnmmlhnz",entorno:"pruebas",piloto,poolLectura,poolImportacion,autenticar,reloj:()=>ahora});
 return {e,importar,servicios};
}
test("importación completa",async()=>{const {e,importar}=entorno();const r=await importar("token",await solicitud());assert.equal(r.estado,"importada");assert.equal(e.db.jornadas.length,1);assert.equal(e.db.fichajes.length,2);assert.equal(e.db.horas_extra_pro[0].importe,22.5);assert.equal(e.db.agenda_eventos.length,1);assert.equal(e.db.fichajes[1].fecha,fecha+"T16:30:00.000Z");assert.equal(e.liberadas,1);});
test("copia repetida conserva estado pagado",async()=>{const {e,importar}=entorno();const s=await solicitud();await importar("token",s);e.db.horas_extra_pro[0].estado="pagada";const antes=clone(e.db);e.consultas=[];assert.equal((await importar("token",s)).estado,"ya_registrada");assert.deepEqual(e.db,antes);assert.equal(e.consultas.some(q=>q.startsWith("insert into")),false);});
test("respuesta perdida después de COMMIT se recupera",async()=>{const {e,importar}=entorno({perderCommit:true});const s=await solicitud();await assert.rejects(()=>importar("token",s),{codigo:"ZX_RESULTADO_INCIERTO"});assert.equal(e.db.jornadas.length,1);assert.equal((await importar("token",s)).estado,"ya_registrada");assert.equal(e.db.jornadas.length,1);});
test("fallo en cada tabla revierte todas las filas",async()=>{for(const tabla of Object.keys(empty)){const {e,importar}=entorno({fallar:tabla});const s=await solicitud();await assert.rejects(()=>importar("token",s));assert.deepEqual(e.db,empty);assert.equal(e.consultas.includes("ROLLBACK"),true);assert.equal(e.liberadas,1);}});
test("protección incompleta no permite escrituras",async()=>{for(const k of ["cerradas","limitado","operaciones_unicas"]){const {e,importar}=entorno();e.proteccion[k]=false;await assert.rejects(async()=>importar("token",await solicitud()));assert.deepEqual(e.db,empty);}});
test("revocación final revierte la importación",async()=>{const {e,importar}=entorno({revocar:true});await assert.rejects(async()=>importar("token",await solicitud()));assert.deepEqual(e.db,empty);});
test("otro propietario no abre conexión",async()=>{const {e,importar}=entorno({identidad:{...identidad,propietario:uuid(999)}});await assert.rejects(async()=>importar("token",await solicitud()));assert.equal(e.conexiones,0);});
test("confirmación modificada no escribe",async()=>{const {e,importar}=entorno();const s=await solicitud();s.esperado.importeCentimos=1;await assert.rejects(()=>importar("token",s));assert.deepEqual(e.db,empty);});
test("condiciones laborales no verificadas",async()=>{const {e,importar}=entorno({historico:{...historico,verificado:false}});await assert.rejects(async()=>importar("token",await solicitud()));assert.deepEqual(e.db,empty);});
test("evento de agenda ausente bloquea recuperación",async()=>{const {e,importar}=entorno();const s=await solicitud();await importar("token",s);e.db.agenda_eventos=[];const antes=clone(e.db);await assert.rejects(()=>importar("token",s));assert.deepEqual(e.db,antes);});
test("jornada de otra procedencia no se sobrescribe",async()=>{const {e,importar}=entorno();const s=await solicitud();await importar("token",s);e.db.jornadas[0].operacion_id=null;const antes=clone(e.db);await assert.rejects(()=>importar("token",s));assert.deepEqual(e.db,antes);});
test("desactivado no consulta ni autentica",async()=>{const {e,importar}=entorno({}, {habilitado:false});await assert.rejects(async()=>importar("token",await solicitud()));assert.equal(e.conexiones,0);assert.equal(e.auth,0);});

const multi=JSON.stringify({...JSON.parse(copia),jornadas:[[10,"07:00:00","11:00:00"],[20,"12:00:00","16:00:00"],[30,"17:00:00","19:00:00"]].map(([n,a,b])=>({id:uuid(n),fecha,festivo:false,eventos:[{id:uuid(n+1),tipo:"entrada",fecha:fecha+"T"+a+".000Z"},{id:uuid(n+2),tipo:"salida",fecha:fecha+"T"+b+".000Z"}]}))});
test("varias jornadas se confirman conjuntamente",async()=>{const {e,importar}=entorno();const r=await importar("token",await solicitud(multi));assert.equal(r.jornadas.length,3);assert.equal(r.jornada_id,undefined);assert.deepEqual(e.db.jornadas.map(j=>j.segundos_objetivo),[28800,14400,0]);assert.equal(e.db.fichajes.length,6);assert.equal(e.db.horas_extra_pro.length,1);assert.equal(e.db.horas_extra_pro[0].importe,30);assert.equal(e.db.horas_extra_pro[0].jornada_id,e.db.jornadas[2].id);assert.equal(e.db.agenda_eventos[0].origen_id,e.db.jornadas[2].id);assert.equal(e.consultas.filter(q=>q==="COMMIT").length,1);});
test("fallo en segunda jornada revierte también la primera",async()=>{const {e,importar}=entorno({fallarEn:{tabla:"jornadas",indice:1}});await assert.rejects(async()=>importar("token",await solicitud(multi)));assert.deepEqual(e.db,empty);});
test("fallo en movimiento de la última jornada revierte todo",async()=>{const {e,importar}=entorno({fallarEn:{tabla:"fichajes",indice:5}});await assert.rejects(async()=>importar("token",await solicitud(multi)));assert.deepEqual(e.db,empty);});
test("respuesta perdida del lote completo y repetición sin duplicar",async()=>{const {e,importar}=entorno({perderCommit:true});const s=await solicitud(multi);await assert.rejects(()=>importar("token",s),{codigo:"ZX_RESULTADO_INCIERTO"});const antes=clone(e.db);const r=await importar("token",s);assert.equal(r.estado,"ya_registrada");assert.equal(r.jornadas.length,3);assert.deepEqual(e.db,antes);});
test("no completa parcialmente un día ya registrado",async()=>{const {e,importar}=entorno();const s=await solicitud(multi);await importar("token",s);e.db.jornadas.pop();const antes=clone(e.db);await assert.rejects(()=>importar("token",s));assert.deepEqual(e.db,antes);});
test("reintento múltiple conserva liquidación pagada",async()=>{const {e,importar}=entorno();const s=await solicitud(multi);await importar("token",s);e.db.horas_extra_pro[0].estado="pagada";const antes=clone(e.db);assert.equal((await importar("token",s)).estado,"ya_registrada");assert.deepEqual(e.db,antes);});

// Composición V1001: mismos servicios y proveedor histórico que usará el servidor.
test("servicios: revisión e importación comparten la fuente histórica",async()=>{const {e,servicios}=entorno(),s=servicios();const r=await s.revisar("token",{copias:[copia],desde:fecha,hasta:fecha});assert.equal(r.dias[0].accion,"preparar");assert.equal(r.dias[0].importeCentimos,2250);assert.equal(e.conexiones,0);const recibo=await s.importar("token",{copias:[copia],fecha,esperado:r.dias[0]});assert.equal(recibo.estado,"importada");assert.equal(e.db.horas_extra_pro[0].importe,22.5);assert.equal(e.consultas.filter(q=>q===Q_CONDICIONES).length,2);});
test("servicios: revisión anulada impide la escritura",async()=>{const {e,servicios}=entorno(),s=servicios();const r=await s.revisar("token",{copias:[copia],desde:fecha,hasta:fecha});e.historico={...e.historico,verificado:false};await assert.rejects(()=>s.importar("token",{copias:[copia],fecha,esperado:r.dias[0]}),{codigo:"ZX_HISTORICO_NO_VERIFICADO"});assert.deepEqual(e.db,empty);});
test("servicios: desactivados y producción rechazados",async()=>{const s=crearServiciosImportacionLocal();await assert.rejects(s.revisar(),{codigo:"ZX_ACCESO_DENEGADO"});await assert.rejects(s.importar(),{codigo:"ZX_ACCESO_DENEGADO"});assert.throws(()=>crearServiciosImportacionLocal({habilitado:true,entorno:"produccion"}),{codigo:"ZX_ACCESO_DENEGADO"});});
