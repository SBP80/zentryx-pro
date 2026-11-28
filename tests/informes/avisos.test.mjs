import test from "node:test";
import assert from "node:assert/strict";
import {horarioAvisos,evaluarAvisos,periodoAviso,ejecutarAvisos,evaluarAvisosDoble} from "../../server/informes/avisos.mjs";
const fecha="2026-11-27";
const preferencias={habilitado:true,avisar_comida:true,inicio_comida:"14:00",fin_comida:"15:00",avisar_normales:true,informe_normales:"17:05",avisar_extras:true,informe_extras:"17:05",margen_min:0};
const e=(tipo,h,f=fecha)=>({tipo,created_at:f+"T"+h+":00+01:00"});
const entrada=e("entrada","08:00"),comida=e("inicio_comida","14:00"),regreso=e("fin_comida","15:00"),salida=e("salida","17:00");
const informe=(tipo,f=fecha)=>({...periodoAviso(tipo,f),verificado:true,pendiente:true,sinJornadasAbiertas:true,tieneDatos:true,estado:"pendiente"});
const base=(hora="08:00",cambios={})=>({ahora:fecha+"T"+hora+":00+01:00",usuario_id:"a",empresa_id:"empresa-a",activo:true,preferencias,horario:{entrada:"08:00",salida:"17:00"},contexto:{fecha,verificado:true,festivo:false,ausencia:false,bloquearFichaje:false,objetivoMin:480},eventos:[],informes:{},...cambios});
const tipos=x=>evaluarAvisos(x).map(a=>a.tipo);
test("01 reutiliza entrada y salida de horario personal",()=>{
 const h=horarioAvisos({horario:{entrada:"08:00",salida:"17:00"},control:{entrada:"07:30"},preferencias});
 assert.equal(h.entrada,450);assert.equal(h.salida,1020);
});
test("02 entrada pendiente a la hora configurada",()=>{assert.deepEqual(tipos(base("07:59")),[]);assert.deepEqual(tipos(base()),["entrada"]);});
test("03 entrada ya registrada no avisa",()=>assert.deepEqual(tipos(base("08:05",{eventos:[entrada]})),[]));
test("04 inicio de comida pendiente",()=>assert.deepEqual(tipos(base("14:01",{eventos:[entrada]})),["inicio_comida"]));
test("05 regreso de comida pendiente",()=>assert.deepEqual(tipos(base("15:02",{eventos:[entrada,comida]})),["fin_comida"]));
test("06 regreso ya registrado no avisa",()=>assert.deepEqual(tipos(base("15:02",{eventos:[entrada,comida,regreso]})),[]));
test("07 salida pendiente incluso con pausa abierta",()=>{
 assert.deepEqual(tipos(base("17:01",{eventos:[entrada,comida]})),["salida"]);
 assert.deepEqual(tipos(base("17:01",{eventos:[entrada,comida,regreso,salida]})),[]);
});
test("08 sin jornada iniciada no inventa comida o salida",()=>assert.deepEqual(tipos(base("18:00")),[]));
test("09 festivo, ausencia y jornada cero no generan avisos de fichaje",()=>{
 for(const cambio of [{festivo:true},{ausencia:true},{objetivoMin:0},{bloquearFichaje:true}]){
 const b=base();b.contexto={...b.contexto,...cambio};assert.deepEqual(tipos(b),[]);
 }
});
test("10 no avisa si faltan datos frescos o usuario está inactivo",()=>{
 const b=base();assert.deepEqual(tipos({...b,activo:false}),[]);
 assert.deepEqual(tipos({...b,contexto:{...b.contexto,verificado:false}}),[]);
 assert.deepEqual(tipos({...b,contexto:{...b.contexto,fecha:"2026-11-26"}}),[]);
});
test("11 configuración incompleta o nocturna no inventa horas",()=>{
 assert.deepEqual(tipos(base("08:00",{horario:{salida:"17:00"}})),[]);
 assert.deepEqual(tipos(base("22:00",{horario:{entrada:"22:00",salida:"06:00"}})),[]);
});
test("12 margen y desactivación respetados",()=>{
 const p={...preferencias,margen_min:5};assert.deepEqual(tipos(base("08:04",{preferencias:p})),[]);
 assert.deepEqual(tipos(base("08:05",{preferencias:p})),["entrada"]);
 assert.deepEqual(tipos(base("08:05",{preferencias:{...p,habilitado:false}})),[]);
});
test("13 viernes recuerda normales después del cierre",()=>{
 const b=base("17:04",{eventos:[entrada,comida,regreso,salida],informes:{normales:informe("normales")}});
 assert.deepEqual(tipos(b),[]);b.ahora=fecha+"T17:05:00+01:00";assert.deepEqual(tipos(b),["normales"]);
 assert.deepEqual(periodoAviso("normales",fecha),{desde:"2026-11-23",hasta:fecha});
});
test("14 jueves recuerda extras del viernes anterior al jueves",()=>{
 const f="2026-11-26",b=base("17:05",{ahora:f+"T17:05:00+01:00",eventos:[e("entrada","08:00",f),e("salida","17:00",f)],informes:{extras:informe("extras",f)}});
 b.contexto={...b.contexto,fecha:f};
 assert.deepEqual(tipos(b),["extras"]);assert.deepEqual(periodoAviso("extras",f),{desde:"2026-11-20",hasta:f});
});
test("15 informe abierto, enviado, incierto o vacío no avisa",()=>{
 for(const cambio of [{sinJornadasAbiertas:false},{estado:"enviado"},{estado:"incierto"},{tieneDatos:false},{verificado:false},{pendiente:false}]){
 const b=base("17:05",{eventos:[entrada,salida],informes:{normales:{...informe("normales"),...cambio}}});assert.deepEqual(tipos(b),[]);
 }
 assert.deepEqual(tipos(base("17:05",{eventos:[entrada],informes:{normales:informe("normales")}})),["salida"]);
});
test("16 aviso único por empresa, trabajador, fecha y tipo",()=>{
 const b=base();const a=evaluarAvisos(b)[0];assert.deepEqual(tipos({...b,enviados:[a.clave]}),[]);
 assert.deepEqual(tipos({...b,usuario_id:"b",enviados:[a.clave]}),["entrada"]);
});
test("17 hora de Madrid y cambio de horario de verano",()=>{
 const b=base();b.ahora="2026-07-10T06:00:00Z";b.contexto={...b.contexto,fecha:"2026-07-10"};
 assert.deepEqual(tipos(b),["entrada"]);
});
test("18 eventos incoherentes no generan avisos",()=>{
 assert.deepEqual(tipos(base("15:00",{eventos:[comida]})),[]);
 assert.deepEqual(tipos(base("15:00",{eventos:[comida,entrada]})),[]);
});
test("19 reserva atómica simulada impide duplicados",async()=>{
 const reservas=new Set(),envios=[],registros=[];
 const adaptador={reservar:async a=>{if(reservas.has(a.clave))return false;reservas.add(a.clave);return true;},notificar:async a=>{envios.push(a);return {aceptado:true};},registrar:async(k,s)=>registros.push([k,s])};
 await Promise.all([ejecutarAvisos(base(),adaptador),ejecutarAvisos(base(),adaptador)]);
 assert.equal(envios.length,1);assert.equal(registros[0][1],"aceptado");
});
test("20 fallo de notificación no se declara recibido ni se repite",async()=>{
 const reservas=new Set(),registros=[];
 const adaptador={reservar:async a=>{if(reservas.has(a.clave))return false;reservas.add(a.clave);return true;},notificar:async()=>{throw Error("red");},registrar:async(k,s)=>registros.push(s)};
 await ejecutarAvisos(base(),adaptador);await ejecutarAvisos(base(),adaptador);assert.deepEqual(registros,["incierto"]);
});

const doble=(hora,eventos=[],enviados=[],cambios={})=>evaluarAvisosDoble(base(hora,{eventos,enviados,preferencias:{...preferencias,margen_min:5},...cambios}));
test("21 doble aviso: cuatro acciones, hora exacta y cinco minutos después",()=>{
 for(const [tipo,h1,h2,eventos] of [["entrada","08:00","08:05",[]],["inicio_comida","14:00","14:05",[entrada]],["fin_comida","15:00","15:05",[entrada,comida]],["salida","17:00","17:05",[entrada,comida,regreso]]]){
  const a=doble(h1,eventos)[0],b=doble(h2,eventos,[a.clave])[0];
  assert.equal(a.tipo,tipo);assert.equal(a.intento,1);assert.equal(b.tipo,tipo);assert.equal(b.intento,2);assert.notEqual(a.clave,b.clave);
  assert.deepEqual(doble(h2,eventos,[a.clave,b.clave]),[]);
 }
});
test("22 doble aviso: sin tercer aviso, sin recuperar avisos atrasados",()=>{
 for(const h of ["07:59","08:01","08:04","08:06","08:30","13:59"])assert.deepEqual(doble(h),[]);
 assert.deepEqual(doble("17:06",[entrada]),[]);
 assert.equal(doble("08:05").length,1);assert.equal(doble("08:05")[0].intento,2);
});
test("23 doble aviso: fichar entre los dos cancela el segundo",()=>{
 for(const [h,eventos] of [["08:05",[e("entrada","08:03")]],["14:05",[entrada,e("inicio_comida","14:03")]],["15:05",[entrada,comida,e("fin_comida","15:03")]],["17:05",[entrada,comida,regreso,e("salida","17:03")]]])assert.deepEqual(doble(h,eventos),[]);
});
test("24 doble aviso: respeta calendario, permisos, configuración y eventos futuros",()=>{
 for(const c of [{festivo:true},{ausencia:true},{objetivoMin:0},{bloquearFichaje:true},{verificado:false}])assert.deepEqual(doble("08:05",[],[],{contexto:{...base().contexto,...c}}),[]);
 assert.deepEqual(doble("08:05",[],[],{activo:false}),[]);
 assert.deepEqual(doble("08:05",[],[],{preferencias:{...preferencias,habilitado:false}}),[]);
 assert.deepEqual(doble("08:05",[],[],{horario:{entrada:"08:00"}}),[]);
 assert.deepEqual(doble("08:05",[e("entrada","08:06")]),[]);
});
test("25 documentos conservan un aviso y la clave V1",()=>{
 const b=base("17:05",{eventos:[entrada,salida],informes:{normales:informe("normales")}});
 const a=evaluarAvisosDoble(b);assert.deepEqual(a,evaluarAvisos(b));assert.equal(a.length,1);assert.deepEqual(evaluarAvisosDoble({...b,enviados:[a[0].clave]}),[]);
});

test("26 comida personal prevalece y mantiene ambos avisos",()=>{
 const horario={entrada:"08:00",salida:"17:00",inicio_comida:"13:30",fin_comida:"14:30"};
 assert.deepEqual(doble("14:00",[entrada],[],{horario}),[]);
 for(const h of ["13:30","13:35"])assert.equal(doble(h,[entrada],[],{horario})[0].tipo,"inicio_comida");
 for(const h of ["14:30","14:35"])assert.equal(doble(h,[entrada,e("inicio_comida","13:30")],[],{horario})[0].tipo,"fin_comida");
});
test("27 comida personal incompleta o inválida no usa extremos generales",()=>{
 for(const cambio of [{inicio_comida:"13:30",fin_comida:null},{inicio_comida:"",fin_comida:"15:00"},{inicio_comida:"15:30",fin_comida:"14:30"}]){
  const horario={entrada:"08:00",salida:"17:00",...cambio};
  assert.equal(horarioAvisos({horario,preferencias}).inicio_comida,null);
  assert.deepEqual(doble("14:00",[entrada],[],{horario}),[]);
  assert.equal(doble("17:00",[entrada],[],{horario})[0].tipo,"salida");
 }
});
test("28 sin comida personal se conserva la general y el interruptor de comida",()=>{
 const horario={entrada:"08:00",salida:"17:00",inicio_comida:null,fin_comida:null};
 assert.equal(doble("14:00",[entrada],[],{horario})[0].tipo,"inicio_comida");
 assert.deepEqual(doble("14:00",[entrada],[],{horario,preferencias:{...preferencias,avisar_comida:false}}),[]);
});
