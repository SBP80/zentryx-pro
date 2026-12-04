import test from "node:test";
import assert from "node:assert/strict";
import {estadoInicial,registrar} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
import {crearCoordinador} from "../../pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),fecha="2026-12-04",ahora=fecha+"T18:00:00.000Z";
const cuenta={entorno:"pruebas",propietario:id(90),usuario_id:id(91),empresa_id:"allcalor-pruebas",generacion:"1"};
const mov=[["entrada","07:00"],["inicio_descanso","09:00"],["fin_descanso","09:15"],["inicio_comida","13:00"],["fin_comida","14:00"],["salida","17:00"]];
let local=estadoInicial();mov.forEach(([tipo,h],i)=>{local=registrar(local,{tipo,fecha:fecha+"T"+h+":00.000Z",id:id(i+1),jornadaId:id(20)});});
const links=local.jornadas.flatMap(j=>j.eventos.map(e=>({operacion_id:e.id,jornada_id:j.id,propietario:cuenta.propietario,usuario_id:cuenta.usuario_id,empresa_id:cuenta.empresa_id,tipo:e.tipo,fecha:e.fecha})));
const prefix=n=>n?[{...local.jornadas[0],eventos:local.jornadas[0].eventos.slice(0,n)}]:[];
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture({n=0,habilitar=true,perdida=false,sinGuardar=false,offline=false,antigua=false,vinculaciones=links,otra=false,fechaHoy=ahora,cambio=false,segundo=false}={}){
 let k=n,s={...cuenta},lecturas=0,envios=[],online=!offline;
 let datos=clone(local);
 if(segundo)datos=registrar(datos,{tipo:"entrada",fecha:fecha+"T17:30:00.000Z",id:id(8),jornadaId:id(21)});
 const v=segundo?[...vinculaciones,{operacion_id:id(8),jornada_id:id(21),propietario:s.propietario,usuario_id:s.usuario_id,empresa_id:s.empresa_id,tipo:"entrada",fecha:fecha+"T17:30:00.000Z"}]:vinculaciones;
 const f=crearCoordinador({habilitar,sesion:()=>s,leerLocal:async()=>({local:datos,vinculaciones:v}),online:()=>online,ahora:()=>fechaHoy,leerServidor:async()=>{
  lecturas++;
  return {...cuenta,version:1,leida_en:antigua?fecha+"T17:00:00.000Z":fechaHoy,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:prefix(k),...(otra?{propietario:id(99)}:{})};
 },enviar:async(r,b)=>{envios.push({r,b});if(!sinGuardar)k++;if(cambio)s={...s,generacion:"2"};if(perdida)throw Error("red");return {body:{guardado:true}};}});
 return {run:f.sincronizar,envios,lecturas:()=>lecturas,k:()=>k,copia:()=>JSON.stringify(datos),setOnline:x=>{online=x}};
}
test("desactivado por defecto de despliegue",async()=>{const f=fixture({habilitar:false});assert.equal((await f.run()).codigo,"ZX_ESCRITURA_DESACTIVADA");assert.equal(f.envios.length,0);});
test("sin conexión conserva todo",async()=>{const f=fixture({offline:true});assert.equal((await f.run()).codigo,"ZX_SIN_CONEXION");assert.equal(f.lecturas(),0);assert.equal(f.envios.length,0);});
test("histórico idéntico no transmite",async()=>{const f=fixture({n:6,vinculaciones:[]});assert.equal((await f.run()).codigo,"ZX_HISTORIAL_COINCIDE");assert.equal(f.envios.length,0);});
test("histórico no vinculado no transmite",async()=>{const f=fixture({vinculaciones:[]});assert.equal((await f.run()).codigo,"ZX_HISTORICO_SIN_VINCULAR");assert.equal(f.envios.length,0);});
test("otra cuenta no transmite",async()=>{const f=fixture({otra:true});assert.equal((await f.run()).codigo,"ZX_LECTURA_NO_VERIFICADA");assert.equal(f.envios.length,0);});
test("lectura caducada",async()=>{const f=fixture({antigua:true});assert.equal((await f.run()).codigo,"ZX_LECTURA_CADUCADA");assert.equal(f.envios.length,0);});
test("recuperación histórica no cambia fecha",async()=>{const f=fixture({fechaHoy:"2026-12-05T18:00:00.000Z"});assert.equal((await f.run()).codigo,"ZX_RECUPERACION_HISTORICA_REQUERIDA");assert.equal(f.envios.length,0);});
test("ciclo completo: un movimiento por lectura y cotejo",async()=>{const f=fixture();const antes=f.copia();for(let i=0;i<6;i++){const r=await f.run();assert.equal(r.codigo,"ZX_MOVIMIENTO_COTEJADO");assert.equal(r.pendientes,5-i);assert.equal(r.borrado_local_permitido,false);assert.equal(r.sincronizacion_dispositivo_verificada,false);}
 assert.equal((await f.run()).codigo,"ZX_HISTORIAL_COINCIDE");assert.equal(f.envios.length,6);assert.equal(f.lecturas(),13);assert.equal(f.copia(),antes);assert.equal(f.envios[0].r,"apertura");assert.equal(f.envios[0].b.confirmar_continuacion,false);assert.equal(f.envios[1].r,"pausas");assert.equal(f.envios[1].b.previo_id,id(1));assert.equal(f.envios[5].r,"cierre");assert.equal(f.envios[5].b.previo_id,id(5));});
test("respuesta perdida después de guardar",async()=>{const f=fixture({n:1,perdida:true});assert.equal((await f.run()).codigo,"ZX_MOVIMIENTO_COTEJADO");assert.equal((await f.run()).codigo,"ZX_MOVIMIENTO_COTEJADO");assert.equal(f.envios[1].b.operacion_id,id(3));});
test("respuesta afirmativa sin registro no confirma",async()=>{const f=fixture({sinGuardar:true});assert.equal((await f.run()).codigo,"ZX_CONFIRMACION_PENDIENTE");assert.equal(f.k(),0);assert.equal(f.envios.length,1);});
test("cambio de sesión tras envío",async()=>{const f=fixture({cambio:true});assert.equal((await f.run()).codigo,"ZX_SESION_MODIFICADA");assert.equal(f.lecturas(),1);});
test("dos ejecuciones comparten una promesa",async()=>{const f=fixture();const a=f.run(),b=f.run();assert.equal(a,b);await Promise.all([a,b]);assert.equal(f.envios.length,1);});
test("segunda jornada exige confirmación",async()=>{const f=fixture({n:6,segundo:true});assert.equal((await f.run()).codigo,"ZX_CONTINUACION_REQUIERE_CONFIRMACION");assert.equal(f.envios.length,0);});
