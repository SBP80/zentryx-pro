// Prueba de extremo a extremo exclusiva de CI. No admite URL ni credenciales externas.
// PostgreSQL desechable local; tablas y función temporales, sin privilegios nuevos.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
import {identidad,entorno,jornadaCompleta} from "./fichaje_offline_fixture.mjs";
import {consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
import {sincronizarCierreLocal} from "../../src/core/fichaje_offline_cierre.mjs";
import {guardarContinuacionLocal,consultarContinuacionLocal} from "../../src/core/fichaje_continuacion_cola.mjs";
import {sincronizarCierreContinuacion} from "../../src/core/fichaje_continuacion_cierre.mjs";
const {Client}=pg;
const client=new Client({host:"127.0.0.1",port:5432,database:"zx_prueba",user:"zx_prueba",password:"zx_prueba_local",ssl:false,connectionTimeoutMillis:5000});
const vehiculo="00000000-0000-4000-8000-000000000099",Q="zentryx_backend_queue";
const jCampos=["operacion_id","usuario_id","usuario","nombre","fecha","entrada","created_at","estado","es_festivo","tipo_festivo","solicitud_id","tipo_ausencia","minutos_justificados","observacion_laboral","segundos_objetivo","segundos_faltantes","segundos_trabajados","segundos_descanso","segundos_comida","segundos_extra","minutos_objetivo","minutos_faltantes","minutos_trabajados","minutos_descanso","minutos_comida","minutos_extra","horas_extra","vehiculo_id","vehiculo_matricula","km_entrada","km_salida","config_copiada_en","config_origen","config_dia_semana","config_minutos_dia","config_horas_semana","config_hora_entrada","config_hora_salida","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_jornada_max_horas","config_es_dia_laborable","config_vacaciones_anuales","config_asuntos_propios_horas","config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva","config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"];
const fCampos=["operacion_id","usuario_id","usuario","nombre","jornada_id","tipo","created_at","lat","lng","direccion","dispositivo","vehiculo_id","vehiculo_matricula","km_vehiculo"];
const filaJ="to_jsonb(t)||jsonb_build_object('id',t.id::text)";
const filaF="to_jsonb(t)||jsonb_build_object('id',t.id::text,'jornada_id',t.jornada_id::text)";
const consulta=async(sql,params=[])=>{const r=await client.query(sql,params);return r.rows;};
function exactos(p,campos){assert.ok(Object.keys(p).every(k=>campos.includes(k)),"Campo fuera del esquema de pruebas");}
async function insertar(tipo,p){
 const j=tipo==="jornada",campos=j?jCampos:fCampos,t=j?"zx_jornadas":"zx_fichajes",fila=j?filaJ:filaF;
 exactos(p,campos);
 const presentes=campos.filter(k=>Object.hasOwn(p,k));
 const nombres=presentes.join(",");
 const r=await consulta("insert into pg_temp."+t+" as t ("+nombres+") select "+nombres+" from jsonb_populate_record(null::pg_temp."+t+",$1::jsonb) returning "+fila+" as fila",[JSON.stringify(p)]);
 return r[0].fila;
}
async function buscar(tipo,op,u){
 const j=tipo==="jornada",t=j?"zx_jornadas":"zx_fichajes",fila=j?filaJ:filaF;
 const r=await consulta("select "+fila+" as fila from pg_temp."+t+" t where operacion_id=$1::uuid and usuario_id=$2",[op,u]);
 assert.ok(r.length<=1);return r[0]?.fila??null;
}
async function leerCierre(id,u){
 const j=await consulta("select "+filaJ+" as fila from pg_temp.zx_jornadas t where id=$1::bigint and usuario_id=$2",[id,u]);
 assert.equal(j.length,1);
 const fs=await consulta("select "+filaF+" as fila from pg_temp.zx_fichajes t where jornada_id=$1::bigint order by created_at,id",[id]);
 const hs=await consulta("select to_jsonb(t) as fila from pg_temp.zx_horas_extra t where jornada_id=$1",[id]);
 const ag=await consulta("select to_jsonb(t) as fila from pg_temp.zx_agenda t where origen='fichaje_extra' and origen_id=$1",[id]);
 return {jornada:j[0].fila,fichajes:fs.map(x=>x.fila),horasExtra:hs.map(x=>x.fila),agenda:ag.map(x=>x.fila)};
}
const red={online:true,perderMovimiento:null,perderCierre:false};
function comprobarRed(){if(!red.online)throw Error("Conexión de prueba interrumpida");}
const transporte={
 async buscarJornada(op,u){comprobarRed();return buscar("jornada",op,u);},
 async insertarJornada(p){comprobarRed();return insertar("jornada",p);},
 async buscarFichaje(op,u){comprobarRed();return buscar("fichaje",op,u);},
 async insertarFichaje(p){
  comprobarRed();const r=await insertar("fichaje",p);
  if(red.perderMovimiento===p.tipo){red.perderMovimiento=null;red.online=false;throw Error("Respuesta de movimiento perdida");}
  return r;
 },
 async leerCierre(id,u){comprobarRed();return leerCierre(id,u);},
 async aplicarCierre(p){
  comprobarRed();await client.query("begin");
  try{
   // La función SQL calcula desde los movimientos persistidos, no desde los importes del cliente.
   await client.query("select id from pg_temp.zx_jornadas where id=$1::bigint and usuario_id=$2 for update",[p.jornada_id,p.identidad.usuario_id]);
   assert.deepEqual(await leerCierre(p.jornada_id,p.identidad.usuario_id),p.esperado);
   await client.query("select pg_temp.zx_cierre_prueba($1::uuid,$2,$3::uuid[],$4)",[p.operacion_id,p.identidad.usuario_id,p.esperado.fichajes.map(x=>x.operacion_id),"Europe/Madrid"]);
   await client.query("commit");
  }catch(e){await client.query("rollback");throw e;}
  if(red.perderCierre){red.perderCierre=false;red.online=false;throw Error("Respuesta de cierre perdida");}
 }
};
const cerrar=e=>sincronizarCierreLocal(e.b,{transporte,obtenerIdentidad:()=>({...identidad}),hayConexion:()=>red.online,zonaHoraria:"Europe/Madrid"});
try{
 await client.connect();
 assert.equal((await consulta("select current_database() as nombre"))[0].nombre,"zx_prueba");
 await client.query("set timezone to 'UTC'");
 await client.query(await readFile(new URL("./fichaje_cierre_fixture.sql",import.meta.url),"utf8"));
 // Obligar a tratar correctamente bigint superiores al rango exacto de Number.
 await client.query("alter table pg_temp.zx_jornadas alter column id restart with 9007199254740993");
 await client.query("alter table pg_temp.zx_fichajes alter column id restart with 9007199254740993");
 let e=entorno();jornadaCompleta(e,vehiculo);
 const original=consultarJornadasLocales(e.b,identidad)[0],antes=e.almacen.get(Q);
 red.perderMovimiento="inicio_comida";
 await assert.rejects(cerrar(e));assert.equal(e.almacen.get(Q),antes);
 assert.equal((await consulta("select count(*)::int as n from pg_temp.zx_fichajes"))[0].n,4);
 console.log("OK: PostgreSQL conservó cuatro fichajes antes de la pérdida de respuesta.");
 e=entorno(e.almacen,e.contador);red.online=true;
 // Fallo real de una restricción de Agenda: debe revertir resumen y horas extra.
 await client.query("alter table pg_temp.zx_agenda add constraint zx_error_agenda check(usuario_id<>'u-ficticio')");
 await assert.rejects(cerrar(e));assert.equal(e.almacen.get(Q),antes);
 const id="9007199254740993";
 const trasFallo=await leerCierre(id,identidad.usuario_id);
 assert.equal(trasFallo.fichajes.length,6);assert.equal(trasFallo.jornada.estado,"abierta");assert.equal(trasFallo.horasExtra.length,0);assert.equal(trasFallo.agenda.length,0);
 await client.query("alter table pg_temp.zx_agenda drop constraint zx_error_agenda");
 console.log("OK: fallo SQL de Agenda revierte resumen y horas extra, conserva seis movimientos originales.");
 red.perderCierre=true;
 await assert.rejects(cerrar(e),/Respuesta de cierre perdida/);assert.equal(e.almacen.get(Q),antes);
 const cerrado=await leerCierre(id,identidad.usuario_id);assert.equal(cerrado.jornada.estado,"cerrada");assert.equal(cerrado.horasExtra.length,1);assert.equal(cerrado.agenda.length,1);
 e=entorno(e.almacen,e.contador);red.online=true;
 const r=await cerrar(e);assert.equal(r.confirmados,6);assert.equal(r.jornada_id,id);assert.equal(e.motor.estado().pendientes,0);
 const resultado=await leerCierre(id,identidad.usuario_id),j=resultado.jornada;
 assert.equal(j.id,id);assert.equal(j.segundos_trabajados,28800);assert.equal(j.segundos_objetivo,25200);assert.equal(j.minutos_extra,60);assert.equal(j.km_entrada,100);assert.equal(j.km_salida,142);assert.equal(j.vehiculo_id,vehiculo);assert.equal(resultado.horasExtra[0].importe,18);assert.equal(resultado.agenda[0].hora_inicio,"08:00:00");
 assert.equal(resultado.horasExtra[0].id,cerrado.horasExtra[0].id);assert.equal(resultado.agenda[0].id,cerrado.agenda[0].id);
 assert.equal(resultado.fichajes.length,6);assert.equal(resultado.fichajes[0].id,id);
 for(const ev of original.eventos){const f=resultado.fichajes.find(x=>x.operacion_id===ev.operacion_id);assert.ok(f);assert.equal(Date.parse(f.created_at),Date.parse(ev.created_at));}
 console.log("OK: motor real, cola, SQL real, identificadores bigint exactos, reintentos, vehículo y cierre completo sin duplicados.");
 // Caso adicional: jornada y dos fichajes anteriores de una versión sin UUID.
 // No reutilizar los datos del caso previo ni modificar tablas de producción.
 await client.query("truncate pg_temp.zx_agenda,pg_temp.zx_horas_extra,pg_temp.zx_fichajes,pg_temp.zx_jornadas");
 const hora=t=>"2026-11-28T"+t+"Z";
 const anterior=await insertar("jornada",{usuario_id:identidad.usuario_id,usuario:"ficticio",nombre:"Prueba",fecha:"2026-11-28",entrada:hora("07:00:00"),estado:"abierta",segundos_objetivo:25200,config_precio_extra:18,vehiculo_id:vehiculo,vehiculo_matricula:"TEST",km_entrada:100});
 await insertar("fichaje",{jornada_id:anterior.id,usuario_id:identidad.usuario_id,tipo:"entrada",created_at:hora("07:00:00"),vehiculo_id:vehiculo,vehiculo_matricula:"TEST",km_vehiculo:100});
 await insertar("fichaje",{jornada_id:anterior.id,usuario_id:identidad.usuario_id,tipo:"inicio_descanso",created_at:hora("09:00:00")});
 const alcance={...identidad,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:hora("09:10:00"),valido_hasta:hora("10:00:00")};
 const leerMixta=async(id,u)=>({...alcance,...await leerCierre(id,u)});
 const base=await leerMixta(anterior.id,identidad.usuario_id);
 delete base.horasExtra;delete base.agenda;
 assert.equal(base.jornada.operacion_id,null);assert.ok(base.fichajes.every(f=>f.operacion_id===null));
 const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
 let em=entorno();
 for(const [tipo,n,h] of [["fin_descanso",20,"09:15:00"],["inicio_comida",21,"13:00:00"],["fin_comida",22,"14:00:00"],["salida",23,"16:15:00"]]){
  const accion={...identidad,jornada_id:anterior.id,tipo,operacion_id:uuid(n),created_at:hora(h),...(tipo==="salida"?{vehiculo_id:vehiculo,vehiculo_matricula:"TEST",km_vehiculo:142}:{})};
  guardarContinuacionLocal(em.b,{identidad,accion,base:n===20?base:null});
  em=entorno(em.almacen,em.contador);
 }
 assert.equal(consultarContinuacionLocal(em.b,identidad).pendientes,4);
 const colaMixta=em.almacen.get(Q);
 let mutar=false,cierres=0;
 const mixto={
  async leerContinuacion(id,u){comprobarRed();return leerMixta(id,u);},
  async leerCierreContinuacion(id,u){comprobarRed();return leerMixta(id,u);},
  async insertarSiCoincide(p){
   comprobarRed();
   if(mutar){mutar=false;await client.query("update pg_temp.zx_fichajes set created_at=created_at+interval '1 second' where id=$1::bigint",[base.fichajes[1].id]);}
   await client.query("begin");
   try{
    await client.query("select id from pg_temp.zx_jornadas where id=$1::bigint and usuario_id=$2 for update",[p.jornada_id,p.identidad.usuario_id]);
    assert.deepEqual(await leerMixta(p.jornada_id,p.identidad.usuario_id),p.esperado);
    await insertar("fichaje",p.fichaje);await client.query("commit");
   }catch(error){await client.query("rollback");throw error;}
   if(red.perderMovimiento===p.fichaje.tipo){red.perderMovimiento=null;red.online=false;throw Error("Respuesta de movimiento perdida");}
  },
  async aplicarCierreContinuacion(p){
   comprobarRed();await client.query("begin");
   try{
    await client.query("select id from pg_temp.zx_jornadas where id=$1::bigint and usuario_id=$2 for update",[p.jornada_id,p.identidad.usuario_id]);
    assert.deepEqual(await leerMixta(p.jornada_id,p.identidad.usuario_id),p.esperado);
    await client.query("select pg_temp.zx_cierre_por_id_prueba($1::bigint,$2,$3::bigint[],$4)",[p.jornada_id,p.identidad.usuario_id,p.esperado.fichajes.map(x=>x.id),"Europe/Madrid"]);
    await client.query("commit");cierres++;
   }catch(error){await client.query("rollback");throw error;}
   if(red.perderCierre){red.perderCierre=false;red.online=false;throw Error("Respuesta de cierre perdida");}
  }
 };
 const cerrarMixta=()=>sincronizarCierreContinuacion(em.b,{transporte:mixto,obtenerIdentidad:()=>({...identidad}),hayConexion:()=>red.online,zonaHoraria:"Europe/Madrid"});
 mutar=true;
 await assert.rejects(cerrarMixta());assert.equal(em.almacen.get(Q),colaMixta);assert.equal((await leerMixta(anterior.id,identidad.usuario_id)).fichajes.length,2);
 await client.query("update pg_temp.zx_fichajes set created_at=$1::timestamptz where id=$2::bigint",[base.fichajes[1].created_at,base.fichajes[1].id]);
 console.log("OK: continuación rechaza modificación real del historial entre lectura e inserción.");
 red.perderMovimiento="inicio_comida";
 await assert.rejects(cerrarMixta(),/Respuesta de movimiento perdida/);assert.equal(em.almacen.get(Q),colaMixta);assert.equal((await leerMixta(anterior.id,identidad.usuario_id)).fichajes.length,4);
 em=entorno(em.almacen,em.contador);red.online=true;
 await client.query("alter table pg_temp.zx_agenda add constraint zx_error_agenda_mixta check(usuario_id<>'u-ficticio')");
 await assert.rejects(cerrarMixta());assert.equal(em.almacen.get(Q),colaMixta);
 const falloMixto=await leerMixta(anterior.id,identidad.usuario_id);assert.equal(falloMixto.jornada.estado,"abierta");assert.equal(falloMixto.horasExtra.length,0);assert.equal(falloMixto.fichajes.length,6);
 await client.query("alter table pg_temp.zx_agenda drop constraint zx_error_agenda_mixta");
 red.perderCierre=true;
 await assert.rejects(cerrarMixta(),/Respuesta de cierre perdida/);assert.equal(em.almacen.get(Q),colaMixta);
 em=entorno(em.almacen,em.contador);red.online=true;
 const finMixto=await cerrarMixta();assert.equal(finMixto.confirmados,4);assert.equal(finMixto.recuperado,true);assert.equal(cierres,1);
 const finalMixto=await leerMixta(anterior.id,identidad.usuario_id);
 assert.equal(finalMixto.jornada.operacion_id,null);assert.equal(finalMixto.jornada.segundos_trabajados,28800);assert.equal(finalMixto.jornada.minutos_extra,60);
 assert.equal(finalMixto.jornada.km_entrada,100);assert.equal(finalMixto.jornada.km_salida,142);assert.equal(finalMixto.horasExtra[0].importe,18);assert.equal(finalMixto.agenda.length,1);
 assert.deepEqual(finalMixto.fichajes.slice(0,2),base.fichajes);assert.equal(finalMixto.fichajes.length,6);assert.equal(em.b.queue.pending().length,0);
 assert.equal((await consulta("select count(*)::int as n from pg_temp.zx_jornadas"))[0].n,1);
 console.log("OK: jornada antigua sin UUID, cuatro movimientos nuevos, cierre SQL, rollback, recuperación sin duplicados y confirmación de cola.");

}finally{await client.end();}
