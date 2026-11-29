// V1001 - Pruebas del proveedor privado. No usa red ni credenciales reales.
import test from "node:test";
import assert from "node:assert/strict";
import {Q_CONDICIONES,crearProveedorCondicionesImportacion,ZX_VERSION} from "../../server/fichaje/condiciones_importacion.mjs";
const piloto={propietario:"10000000-0000-4000-8000-000000000001",usuario_id:"10000000-0000-4000-8000-000000000002",empresa_id:"zx-ficticia",inicio:"2026-11-30"};
const identidad={verificado:true,propietario:piloto.propietario,usuario_id:piloto.usuario_id,empresa_id:piloto.empresa_id},fecha="2026-11-30",ahora="2026-12-01T10:00:00.000Z";
const rolLectura="zx_fichaje_prueba",rolEscritura="zx_fichaje_importacion_prueba";
const snap={config_dia_semana:"lunes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00",config_hora_salida:"17:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:0,config_comida_max:60,config_jornada_max_horas:10,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:8,config_precio_extra:15,config_precio_extra_nocturna:15,config_precio_extra_festiva:20,config_pais:"España",config_comunidad:"Madrid",config_provincia:"Madrid",config_localidad:"Prueba",config_convenio:"Prueba"};
const fila={fecha,revision:1,verificado:true,sin_ausencias:true,festivo:false,tipo_festivo:null,snapshot:snap,tiempo_valido:true};
function fixture(rows=[fila]){
 const llamadas=[];
 const db=rol=>({async query(q,args){assert.equal(q,Q_CONDICIONES);assert.deepEqual(args,[piloto.usuario_id,piloto.empresa_id,[fecha],ahora,rol]);llamadas.push(rol);return {rows:rows.map(r=>({...r,rol:r.rol??rol}))}}});
 const pool=db(rolLectura),conexion=db(rolEscritura);
 const f=crearProveedorCondicionesImportacion({pool,piloto,rolLectura,rolEscritura});
 return {llamadas,leer:(c={})=>f.leerHistorico({conexion,identidad,fecha,ahora,...c}),revisar:()=>f.leerCondiciones({identidad,fechas:[fecha],ahora})};
}
test("V1001: lectura y escritura usan conexiones distintas y condiciones idénticas",async()=>{
 assert.equal(ZX_VERSION,"1001");const f=fixture(),h=await f.leer(),r=await f.revisar();
 assert.equal(h.verificado,true);assert.equal(h.snapshot.config_minutos_dia,480);assert.ok(Object.isFrozen(h.snapshot));
 assert.deepEqual(r.dias,[{fecha,verificado:true,condiciones:{festivo:false,objetivoSeg:28800,precioCentimos:1500}}]);
 assert.deepEqual(f.llamadas,[rolEscritura,rolLectura]);
});
test("festivo: objetivo cero y tarifa festiva",async()=>{
 const r=await fixture([{...fila,festivo:true,tipo_festivo:"festivo"}]).revisar();
 assert.deepEqual(r.dias[0].condiciones,{festivo:true,objetivoSeg:0,precioCentimos:2000});
});
for(const [nombre,cambio] of Object.entries({
 anulada:{verificado:false},ausencias:{sin_ausencias:false},revision_futura:{tiempo_valido:false},
 dia_contradictorio:{snapshot:{...snap,config_dia_semana:"martes"}},
 tarifa_invalida:{snapshot:{...snap,config_precio_extra:15.001}},incompleta:{snapshot:{}},
 tipo_festivo_ausente:{festivo:true,tipo_festivo:null},objetivo_invalido:{snapshot:{...snap,config_minutos_dia:0}}
})){
 test("rechaza "+nombre,async()=>assert.equal((await fixture([{...fila,...cambio}]).leer()).verificado,false));
}
test("sin evidencia no inventa condiciones",async()=>assert.equal((await fixture([]).leer()).verificado,false));
test("filas duplicadas",async()=>assert.rejects(fixture([fila,fila]).leer(),{codigo:"ZX_HISTORICO_NO_VERIFICADO"}));
test("rol incorrecto",async()=>assert.rejects(fixture([{...fila,rol:"postgres"}]).leer(),{codigo:"ZX_HISTORICO_NO_VERIFICADO"}));
for(const [nombre,cambio] of Object.entries({
 otro_titular:{identidad:{...identidad,propietario:"10000000-0000-4000-8000-000000000009"}},
 fecha_futura:{fecha:"2026-12-02"},fecha_anterior:{fecha:"2026-11-29"}
})){
 test("sin consultar la base: "+nombre,async()=>{const f=fixture();await assert.rejects(f.leer(cambio),{codigo:"ZX_HISTORICO_NO_VERIFICADO"});assert.deepEqual(f.llamadas,[])});
}
