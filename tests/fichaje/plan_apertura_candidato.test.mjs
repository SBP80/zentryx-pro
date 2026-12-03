import test from "node:test";
import assert from "node:assert/strict";
import {planificarApertura} from "../../server/fichaje/plan_apertura_candidato_v1001.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-12-04",ahora=fecha+"T07:00:01.000Z";
const p={entorno:"pruebas",empresa_id:"allcalor-pruebas",usuario_id:id(90),propietario:id(91),sesion_id:id(92),sesion_vigente:true,fichaje_autorizado:true};
const s={config_dia_semana:"viernes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00:00",config_hora_salida:"17:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:12,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:0,config_precio_extra:15,config_precio_extra_nocturna:20,config_precio_extra_festiva:20,config_pais:"Fixture",config_comunidad:"Fixture",config_provincia:"Fixture",config_localidad:"Fixture",config_convenio:"Fixture"};
const c={usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha,verificado:true,calendario_verificado:true,ausencias_verificadas:true,sin_ausencias:true,horario_verificado:true,bloquear_fichaje:false,festivo:false,tipo_festivo:null,objetivo_seg:28800,leida_en:ahora,snapshot:s};
const h={usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha,verificado:true,cobertura_completa:true,jornadas_abiertas:0,conflicto_operacion:false,cerradas:[],leida_en:ahora};
const r={jornada_id:id(1),operacion_id:id(2),fecha:fecha+"T07:00:00.000Z",confirmar_continuacion:false};
const base={peticion:r,identidad:p,condiciones:c,historial:h,ahora};
const plan=x=>planificarApertura({...base,...x});
const previa={...s,usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha,estado:"cerrada",config_origen:"snapshot_jornada_v1",operacion_id:id(3),entrada:fecha+"T05:30:00.000Z",salida:fecha+"T06:30:00.000Z",segundos_objetivo:28800,segundos_trabajados:3600,minutos_justificados:0,es_festivo:false};
test("primera entrada: snapshot íntegro y objetivo efectivo",()=>{const v=plan({});assert.equal(v.jornada.segundos_objetivo,28800);assert.equal(v.jornada.minutos_objetivo,480);assert.equal(v.jornada.config_precio_extra,15);assert.equal(v.fichaje.tipo,"entrada");assert.equal(v.fichaje.jornada_operacion_id,r.jornada_id);assert.equal(v.escritura_permitida,false);});
test("festivo verificado",()=>{const v=plan({condiciones:{...c,festivo:true,tipo_festivo:"fixture",objetivo_seg:0}});assert.equal(v.jornada.segundos_objetivo,0);assert.equal(v.jornada.config_precio_extra_festiva,20);});
test("continuación conserva objetivo pendiente",()=>{const v=plan({peticion:{...r,confirmar_continuacion:true},historial:{...h,cerradas:[previa]}});assert.equal(v.jornada.segundos_objetivo,25200);assert.equal(v.continuacion,true);});
test("continuación fraccional conserva segundos",()=>{const v=plan({peticion:{...r,confirmar_continuacion:true},historial:{...h,cerradas:[{...previa,segundos_trabajados:3599}]}});assert.equal(v.jornada.segundos_objetivo,25201);assert.equal(v.jornada.minutos_objetivo,421);});
test("cambio de configuración conserva objetivo nuevo",()=>{const v=plan({peticion:{...r,confirmar_continuacion:true},historial:{...h,cerradas:[{...previa,config_precio_extra:12}]}});assert.equal(v.jornada.segundos_objetivo,28800);assert.equal(v.cambio_configuracion,true);});
for(const [nombre,params,codigo] of [
 ["condiciones ausentes",{condiciones:null},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["ausencias no comprobadas",{condiciones:{...c,ausencias_verificadas:false}},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["permiso laboral bloqueado",{condiciones:{...c,bloquear_fichaje:true}},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["calendario no comprobado",{condiciones:{...c,calendario_verificado:false}},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["lectura caducada",{condiciones:{...c,leida_en:fecha+"T06:59:00.000Z"}},"ZX_CONDICIONES_NO_VERIFICADAS"],
 ["horario ausente",{condiciones:{...c,snapshot:{...s,config_hora_entrada:null}}},"ZX_CONFIG_INVALIDA"],
 ["tarifa ausente",{condiciones:{...c,snapshot:{...s,config_precio_extra:null}}},"ZX_CONFIG_INVALIDA"],
 ["objetivo del cliente",{peticion:{...r,segundos_objetivo:0}},"ZX_PETICION_INVALIDA"],
 ["otra empresa",{identidad:{...p,empresa_id:"otra"}},"ZX_SESION_INVALIDA"],
 ["sesión caducada",{identidad:{...p,sesion_vigente:false}},"ZX_SESION_INVALIDA"],
 ["jornada abierta",{historial:{...h,jornadas_abiertas:1}},"ZX_HISTORIAL_NO_VERIFICADO"],
 ["historial parcial",{historial:{...h,cobertura_completa:false}},"ZX_HISTORIAL_NO_VERIFICADO"],
 ["operación repetida",{historial:{...h,conflicto_operacion:true}},"ZX_HISTORIAL_NO_VERIFICADO"],
 ["segunda jornada sin confirmar",{historial:{...h,cerradas:[previa]}},"ZX_CONTINUACION_REQUIERE_CONFIRMACION"],
 ["jornada superpuesta",{peticion:{...r,confirmar_continuacion:true},historial:{...h,cerradas:[{...previa,salida:fecha+"T07:10:00.000Z"}]}},"ZX_HISTORIAL_CONTRADICTORIO"],
 ["cero ambiguo",{peticion:{...r,confirmar_continuacion:true},historial:{...h,cerradas:[{...previa,segundos_trabajados:28800}]}},"ZX_OBJETIVO_CERO_REQUIERE_REVISION"],
 ["fecha pasada",{peticion:{...r,fecha:"2026-12-03T07:00:00.000Z"}},"ZX_FECHA_NO_ADMITIDA"],
 ["fecha futura",{peticion:{...r,fecha:fecha+"T08:00:00.000Z"}},"ZX_FECHA_NO_ADMITIDA"],
 ["tramo nocturno",{peticion:{...r,fecha:fecha+"T03:00:00.000Z"}},"ZX_TRAMO_NOCTURNO_PENDIENTE"],
 ["tarifa de otro usuario",{condiciones:{...c,usuario_id:id(99)}},"ZX_CONDICIONES_NO_VERIFICADAS"]
])test(nombre,()=>assert.throws(()=>plan(params),{codigo}));
test("no altera fuentes",()=>{const v=JSON.stringify(base);plan({});assert.equal(JSON.stringify(base),v);});
