import test from "node:test";
import assert from "node:assert/strict";
import {crearProgramadorAvisos} from "../../server/informes/programador_avisos.mjs";
const now=Date.parse("2026-11-27T07:05:00Z");
const A={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"empresa-a"};
const B={...A,propietario:"00000000-0000-4000-8000-000000000003",usuario_id:"00000000-0000-4000-8000-000000000004"};
const C={...A,propietario:B.propietario};
const preferencias={habilitado:true,avisar_comida:true,inicio_comida:"14:00",fin_comida:"15:00",avisar_normales:true,informe_normales:"17:05",avisar_extras:true,informe_extras:"17:05",margen_min:0};
function entorno(cambios={}){
 const estado={ahora:now,lista:[A],preferencias:{...preferencias},lecturas:0,antesLeer:null,antesReservar:null,antesEnviar:null,falloRegistro:false,falloTrabajador:null};
 const reservas=new Set(),envios=[],resultados=[];
 const opts={habilitado:true,reloj:()=>estado.ahora,
  listarTrabajadores:async()=>estado.lista,
  autorizarTrabajador:async p=>p.usuario_id===estado.falloTrabajador?null:p,
  leerContexto:async p=>{
   estado.lecturas++;
   const d={...p,activo:true,leido_en:new Date(estado.ahora).toISOString(),horario:{entrada:"08:00",salida:"17:00"},contexto:{fecha:"2026-11-27",verificado:true,festivo:false,ausencia:false,bloquearFichaje:false,objetivoMin:480},eventos:[],informes:{}};
   return estado.antesLeer?estado.antesLeer(d,estado.lecturas):d;
  },
  almacen:{preferencias:async()=>estado.preferencias,async reservar(a){if(estado.antesReservar)estado.antesReservar(a);if(reservas.has(a.clave))return false;reservas.add(a.clave);return true;},async registrar(k,s){if(estado.falloRegistro)throw Error("fallo");resultados.push([k,s]);}},
  emisor:{async notificar(a){envios.push(a);return estado.antesEnviar?estado.antesEnviar(a):{aceptado:true};}}
 };
 return {api:crearProgramadorAvisos({...opts,...cambios}),opts,estado,reservas,envios,resultados};
}
test("01 desactivado no lee ni emite",async()=>{const e=entorno({habilitado:false});assert.equal((await e.api.ejecutar()).estado,"desactivado");assert.equal(e.estado.lecturas,0);});
test("02 ciclo completo usa motor, reserva, emisor y registro",async()=>{
 const e=entorno();const r=await e.api.ejecutar();assert.equal(r.aceptados,1);assert.equal(r.trabajadores,1);assert.equal(e.envios[0].tipo,"entrada");assert.equal(e.estado.lecturas,3);assert.equal(e.resultados[0][1],"aceptado");
});
test("03 segundo ciclo no repite aviso",async()=>{const e=entorno();await e.api.ejecutar();await e.api.ejecutar();assert.equal(e.envios.length,1);});
test("04 dos instancias comparten la reserva",async()=>{
 const e=entorno(),b=crearProgramadorAvisos(e.opts);
 await Promise.all([e.api.ejecutar(),b.ejecutar()]);assert.equal(e.envios.length,1);
});
test("05 misma instancia no ejecuta dos ciclos simultáneos",async()=>{
 const e=entorno();const r=await Promise.all([e.api.ejecutar(),e.api.ejecutar()]);assert.ok(r.some(x=>x.estado==="en_curso"));assert.equal(e.envios.length,1);
});
test("06 desactivación de empresa bloquea el ciclo",async()=>{const e=entorno();e.estado.preferencias.habilitado=false;assert.equal((await e.api.ejecutar()).omitidos,1);assert.equal(e.estado.lecturas,0);});
test("07 no usa contexto caducado o de otra empresa",async()=>{
 const e=entorno();e.estado.antesLeer=d=>({...d,leido_en:new Date(now-31000).toISOString()});await e.api.ejecutar();
 e.estado.antesLeer=d=>({...d,empresa_id:"otra"});await e.api.ejecutar();assert.equal(e.envios.length,0);
});
test("08 fichaje posterior a primera lectura evita reservar",async()=>{
 const e=entorno();e.estado.antesLeer=(d,n)=>n===1?d:{...d,eventos:[{tipo:"entrada",created_at:"2026-11-27T07:03:00Z"}]};
 await e.api.ejecutar();assert.equal(e.reservas.size,0);assert.equal(e.envios.length,0);
});
test("09 fichaje posterior a reserva evita enviar",async()=>{
 const e=entorno();e.estado.antesLeer=(d,n)=>n<=2?d:{...d,eventos:[{tipo:"entrada",created_at:"2026-11-27T07:03:00Z"}]};
 assert.equal((await e.api.ejecutar()).fallidos,1);assert.equal(e.envios.length,0);
});
test("10 trabajador desautorizado y duplicado no emiten",async()=>{
 const e=entorno();e.estado.lista=[A,A,B];e.estado.falloTrabajador=B.usuario_id;
 const r=await e.api.ejecutar();assert.equal(r.aceptados,1);assert.equal(r.omitidos,1);
});
test("11 cuentas incompatibles del mismo trabajador se omiten",async()=>{
 const e=entorno();e.estado.lista=[A,C];assert.equal((await e.api.ejecutar()).omitidos,1);assert.equal(e.envios.length,0);
});
test("12 error de una lectura no bloquea a los demás",async()=>{
 const e=entorno();e.estado.lista=[A,B];e.estado.antesLeer=d=>{if(d.usuario_id===A.usuario_id)throw Error("lectura");return d;};
 const r=await e.api.ejecutar();assert.equal(r.errores,1);assert.equal(r.aceptados,1);assert.equal(e.envios[0].usuario_id,B.usuario_id);
});
test("13 fallo ambiguo se registra y no repite",async()=>{
 const e=entorno();e.estado.antesEnviar=()=>{throw Error("red");};assert.equal((await e.api.ejecutar()).inciertos,1);await e.api.ejecutar();assert.equal(e.envios.length,1);
});
test("14 fallo de registro no vuelve a enviar",async()=>{
 const e=entorno();e.estado.falloRegistro=true;assert.equal((await e.api.ejecutar()).errores,1);await e.api.ejecutar();assert.equal(e.envios.length,1);
});
test("15 lista superior al límite se rechaza sin truncar",async()=>{
 const e=entorno({maxTrabajadores:1});e.estado.lista=[A,B];assert.equal((await e.api.ejecutar()).estado,"limite_trabajadores");assert.equal(e.envios.length,0);
});
test("16 datos del futuro no producen avisos",async()=>{
 const e=entorno();e.estado.antesLeer=d=>({...d,eventos:[{tipo:"entrada",created_at:"2026-11-27T07:06:00Z"}]});await e.api.ejecutar();assert.equal(e.reservas.size,0);
});
test("17 límite temporal impide nuevas reservas",async()=>{
 const e=entorno({maxDuracionMs:1000});e.estado.lista=[A,B];e.estado.antesLeer=(d,n)=>{if(n===1)e.estado.ahora+=2000;return d;};
 const r=await e.api.ejecutar();assert.equal(r.estado,"limite_tiempo");assert.equal(e.envios.length,0);
});
test("18 viernes informe ordinario se procesa después de salida",async()=>{
 const e=entorno();e.estado.ahora=Date.parse("2026-11-27T16:05:00Z");
 e.estado.antesLeer=d=>({...d,eventos:[{tipo:"entrada",created_at:"2026-11-27T07:00:00Z"},{tipo:"salida",created_at:"2026-11-27T16:00:00Z"}],informes:{normales:{verificado:true,desde:"2026-11-23",hasta:"2026-11-27",pendiente:true,sinJornadasAbiertas:true,tieneDatos:true,estado:"pendiente"}}});
 assert.equal((await e.api.ejecutar()).aceptados,1);assert.equal(e.envios[0].tipo,"normales");
});

test("19 dos avisos independientes y ninguna repetición",async()=>{
 const e=entorno();e.estado.ahora=Date.parse("2026-11-27T07:00:00Z");
 await e.api.ejecutar();await e.api.ejecutar();
 e.estado.ahora+=5*60000;await e.api.ejecutar();await e.api.ejecutar();
 e.estado.ahora+=60000;await e.api.ejecutar();
 assert.deepEqual(e.envios.map(a=>a.intento),[1,2]);assert.equal(e.reservas.size,2);
});
test("20 fichaje entre avisos impide el segundo",async()=>{
 const e=entorno();e.estado.ahora=Date.parse("2026-11-27T07:00:00Z");await e.api.ejecutar();
 e.estado.ahora+=5*60000;e.estado.antesLeer=d=>({...d,eventos:[{tipo:"entrada",created_at:"2026-11-27T07:03:00Z"}]});await e.api.ejecutar();
 assert.equal(e.envios.length,1);assert.equal(e.reservas.size,1);
});
