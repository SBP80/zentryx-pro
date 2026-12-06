import test from "node:test";
import assert from "node:assert/strict";
import {resolverCondicionesLaborales as resolver,resolverSnapshotApertura} from "../../server/fichaje/condiciones_laborales_candidato_v1001.mjs";
const empresa={empresa_id:"allcalor-pruebas",laboral:{anio:2026,lunes:480,martes:480,miercoles:480,jueves:480,viernes:480,sabado:0,domingo:0,convenios:[],convenio_verificado:true,fuente_festivos:"oficial_verificada",convenio_vigencia_desde:"2026-01-01",convenio_vigencia_hasta:"2026-12-31",vacaciones:22,asuntos_horas:8,precio_extra:0,precio_extra_nocturna:12,precio_extra_festiva:0,pais:"España",comunidad:"Madrid",provincia:"Madrid",localidad:"Fixture",convenio:"Fixture"}};
const horario={activo:true,anio:2026,lunes:300,viernes:300,hora_entrada:"08:00:00",hora_salida:"17:00:00",descanso_min:0,precio_extra:"15",precio_extra_nocturna:null,precio_extra_festiva:"20",laboral_meta:{version:1,inicializado:true,hereda_jornada:true,hereda_convenio:true,hereda_vacaciones:true,hereda_asuntos:true,hereda_calendario:true}};
const base={empresa,horario,fecha:"2026-12-04"};
test("jornada heredada y tarifas personales; null hereda la tarifa de empresa",()=>{const p=resolver(base);assert.equal(p.config_dia_semana,"viernes");assert.equal(p.config_minutos_dia,480);assert.equal(p.config_horas_semana,40);assert.equal(p.config_precio_extra,15);assert.equal(p.config_precio_extra_nocturna,12);assert.equal(p.config_precio_extra_festiva,20);assert.equal(p.config_hora_entrada,"08:00:00");assert.equal(p.config_vacaciones_anuales,22);assert.equal("config_jornada_max_horas" in p,false);assert.equal("verificado" in p,false);});
test("día sin jornada ordinaria se conserva, no se inventan horas",()=>{assert.equal(resolver({...base,fecha:"2026-12-06"}).config_minutos_dia,0);});
test("tarifa personal cero no se sustituye por la empresarial",()=>{assert.equal(resolver({...base,horario:{...horario,precio_extra_nocturna:0}}).config_precio_extra_nocturna,0);});
for(const [nombre,v] of [["producción",{empresa:{...empresa,empresa_id:"produccion"}}],["sin horario",{horario:null}],["convenio vencido",{fecha:"2027-01-04"}],["día inválido",{fecha:"2026-02-30"}],["tarifa ausente",{horario:{...horario,precio_extra:null},empresa:{...empresa,laboral:{...empresa.laboral,precio_extra:null}}}],["sin herencia",{horario:{...horario,laboral_meta:{...horario.laboral_meta,hereda_jornada:false}}}],["horario incoherente",{horario:{...horario,hora_entrada:"19:00"}}],["calendario no verificado",{empresa:{...empresa,laboral:{...empresa.laboral,fuente_festivos:"manual"}}}]])test(nombre,()=>assert.throws(()=>resolver({...base,...v}),{codigo:"ZX_CONFIG_NO_VERIFICADA"}));

import {snapshot} from "../../server/fichaje/plan_apertura_candidato_v1001.mjs";
const uid="10000000-0000-4000-8000-000000000081";
const control={user_id:uid,entrada:"07:30",salida:"16:30",descanso_max:15,margen_entrada:0,margen_salida:5,comida_max:60,jornada_max_horas:12};
const apertura={...base,horario:{...horario,usuario_id:uid},control};
test("snapshot completo compatible con el plan de apertura: control prevalece y cero explícito se conserva",()=>{
 const s=resolverSnapshotApertura(apertura);assert.deepEqual(snapshot(s,base.fecha),s);
 assert.equal(s.config_hora_entrada,"07:30:00");assert.equal(s.config_hora_salida,"16:30:00");assert.equal(s.config_descanso_max,15);
 assert.equal(s.config_margen_entrada,0);assert.equal(s.config_margen_salida,5);assert.equal(s.config_comida_max,60);assert.equal(s.config_jornada_max_horas,12);
 assert.equal(s.config_precio_extra,15);assert.equal("verificado" in s,false);
});
test("control sin horario propio conserva el horario existente",()=>{const s=resolverSnapshotApertura({...apertura,control:{...control,entrada:null,salida:null,descanso_max:null}});assert.equal(s.config_hora_entrada,"08:00:00");assert.equal(s.config_descanso_max,0);});
for(const [nombre,v] of [["control ausente",null],["control de otro usuario",{...control,user_id:"otro"}],["identidades contradictorias",{...control,usuario_id:"otro"}],["control de otra empresa",{...control,empresa_id:"produccion"}],["margen ausente",{...control,margen_entrada:null}],["comida ausente",{...control,comida_max:null}],["límite no configurado",{...control,jornada_max_horas:0}],["límite ausente",{...control,jornada_max_horas:null}],["horario inválido",{...control,entrada:"18:00"}]])test(nombre,()=>assert.throws(()=>resolverSnapshotApertura({...apertura,control:v}),{codigo:"ZX_CONFIG_NO_VERIFICADA"}));
