import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../sw-avisos.js",import.meta.url),"utf8");
const scope="https://prueba.example.invalid/zentryx/";
function entorno(ventanas=[]){
 const handlers={},notificaciones=[],abiertas=[],foco=[],mensajes=[];
 const self={registration:{scope,async showNotification(title,options){notificaciones.push({title,options});}},
 clients:{async matchAll(){return ventanas.map(v=>({url:v,async focus(){foco.push(v);},postMessage(m){mensajes.push({url:v,tipo:m.tipo});}}));},async openWindow(url){abiertas.push(url);}},
 addEventListener(tipo,f){handlers[tipo]=f;}};
 runInNewContext(src,{self,URL});
 async function push(p,invalido=false){let tarea;handlers.push({data:p===undefined?undefined:{json(){if(invalido)throw Error("JSON");return p;}},waitUntil(v){tarea=v;}});await tarea;}
 async function click(data){let tarea,cerrado=false;handlers.notificationclick({notification:{data,close(){cerrado=true;}},waitUntil(v){tarea=v;}});await tarea;assert.equal(cerrado,true);}
 return {handlers,notificaciones,abiertas,foco,mensajes,push,click};
}
test("01 recibe los seis tipos de aviso y muestra texto visible",async()=>{
 const e=entorno();for(const tipo of ["entrada","inicio_comida","fin_comida","salida","normales","extras"])await e.push({tipo,id:tipo});
 assert.equal(e.notificaciones.length,6);
 assert.equal(e.notificaciones[0].options.body,"Recuerda fichar la entrada.");
 assert.equal(e.notificaciones[5].options.data.tipo,"extras");
});
test("02 los datos privados del mensaje nunca aparecen",async()=>{
 const e=entorno();await e.push({tipo:"extras",nombre:"Nombre privado",body:"999 euros",url:"https://otro.invalid",id:"a"});
 const s=JSON.stringify(e.notificaciones);assert.doesNotMatch(s,/Nombre privado|999 euros|otro.invalid/);
});
test("03 contenido inválido sigue mostrando aviso genérico",async()=>{
 const e=entorno();await e.push(null);await e.push(undefined);await e.push({},true);await e.push({tipo:"__proto__"});
 assert.equal(e.notificaciones.length,4);for(const n of e.notificaciones)assert.equal(n.options.data.tipo,"general");
});
test("04 identificador válido agrupa el mismo aviso",async()=>{
 const e=entorno();await e.push({tipo:"entrada",id:"aviso-1"});await e.push({tipo:"entrada",id:"aviso-1"});
 assert.equal(e.notificaciones[0].options.tag,"zx-aviso-aviso-1");assert.equal(e.notificaciones[0].options.tag,e.notificaciones[1].options.tag);
});
test("05 identificador arbitrario no se utiliza",async()=>{
 const e=entorno();await e.push({tipo:"entrada",id:"<texto privado>"});assert.equal(e.notificaciones[0].options.tag,"zx-aviso-general");
});
test("06 abre el acceso normal cuando la app está cerrada",async()=>{
 const e=entorno();await e.click({url:"https://otro.invalid"});assert.deepEqual(e.abiertas,[scope+"index.html"]);
});
test("07 enfoca la aplicación abierta sin cambiar la ruta",async()=>{
 const url=scope+"app.html?v=3670",e=entorno([url]);await e.click({tipo:"extras"});
 assert.deepEqual(e.foco,[url]);assert.equal(e.abiertas.length,0);
});
test("08 no enfoca páginas ajenas ni de otra aplicación del mismo dominio",async()=>{
 const e=entorno(["https://otro.invalid/zentryx/app.html","https://prueba.example.invalid/otro/app.html"]);await e.click({});
 assert.equal(e.foco.length,0);assert.deepEqual(e.abiertas,[scope+"index.html"]);
});
test("09 conserva Push y solo añade eventos de arranque; no toca sesión",()=>{
 const e=entorno();assert.deepEqual(Object.keys(e.handlers).sort(),["activate","fetch","install","notificationclick","push"]);assert.doesNotMatch(src,/localStorage|sessionStorage|pushManager\.unsubscribe/);
});
test("10 el aviso de prueba se distingue de los reales",async()=>{
 const e=entorno();await e.push({tipo:"prueba",id:"prueba-1"});assert.match(e.notificaciones[0].options.body,/prueba/);
});

test("11 cada fichaje muestra su texto exacto y los dos avisos tienen tags distintos",async()=>{
 const e=entorno();
 for(const [tipo,texto] of [["entrada","Recuerda fichar la entrada."],["inicio_comida","Recuerda fichar el inicio de comida."],["fin_comida","Recuerda fichar el fin de comida."],["salida","Recuerda fichar la salida."]]){
  await e.push({tipo,id:tipo+"-1"});
  await e.push({tipo,id:tipo+"-2"});
  const [a,b]=e.notificaciones.slice(-2);
  assert.equal(a.options.body,texto);assert.equal(b.options.body,texto);
  assert.equal(a.title,"Zentryx PRO");assert.equal(b.title,"Zentryx PRO");
  assert.notEqual(a.options.tag,b.options.tag);assert.equal(a.options.data.tipo,tipo);assert.equal(b.options.data.tipo,tipo);
 }
 assert.equal(new Set(e.notificaciones.map(n=>n.options.tag)).size,8);
});
test("12 al tocar cada recordatorio con la aplicación cerrada se usa el acceso normal",async()=>{
 const e=entorno();
 for(const tipo of ["entrada","inicio_comida","fin_comida","salida"])await e.click({tipo,url:"https://otro.invalid"});
 assert.deepEqual(e.abiertas,Array(4).fill(scope+"index.html"));
});

test("13 avisa a ventana app abierta solo para tipos de fichaje",async()=>{
 const url=scope+"app.html?v=3678",e=entorno([url]);
 for(const tipo of ["entrada","inicio_comida","fin_comida","salida","extras","prueba","general"])await e.click({tipo});
 assert.equal(e.mensajes.length,4);for(const m of e.mensajes)assert.deepEqual(m,{url,tipo:"zx-aviso-fichaje"});
 assert.equal(e.abiertas.length,0);
});
test("14 acceso de inicio no recibe orden de navegación",async()=>{
 const e=entorno([scope+"index.html"]);await e.click({tipo:"entrada"});assert.equal(e.mensajes.length,0);
});

test("15 aviso de vehículo muestra texto fijo sin matrícula ni datos personales",async()=>{
 const e=entorno();await e.push({tipo:"vehiculo_transferido",id:"transferencia-1",matricula:"0000ZZZ",nombre:"Persona privada",body:"Otro texto",url:"https://otro.invalid"});
 const n=e.notificaciones[0];
 assert.equal(n.options.body,"Tienes una nueva asignación de vehículo. Consulta Zentryx PRO.");
 assert.equal(n.options.data.tipo,"vehiculo_transferido");
 assert.equal(n.options.tag,"zx-aviso-transferencia-1");
 assert.doesNotMatch(JSON.stringify(n),/0000ZZZ|Persona privada|Otro texto|otro.invalid/);
});
test("16 transferencias distintas tienen tags distintos y el reintento conserva el suyo",async()=>{
 const e=entorno();for(const id of ["op-1","op-2","op-1"])await e.push({tipo:"vehiculo_transferido",id});
 assert.notEqual(e.notificaciones[0].options.tag,e.notificaciones[1].options.tag);
 assert.equal(e.notificaciones[0].options.tag,e.notificaciones[2].options.tag);
});
test("17 tocar aviso de vehículo no modifica módulo, ficha ni evita el inicio de sesión",async()=>{
 const url=scope+"app.html?v=3689",e=entorno([url]),cerrada=entorno();
 await e.click({tipo:"vehiculo_transferido",url:"https://otro.invalid"});
 assert.deepEqual(e.foco,[url]);assert.equal(e.mensajes.length,0);assert.equal(e.abiertas.length,0);
 await cerrada.click({tipo:"vehiculo_transferido"});
 assert.deepEqual(cerrada.abiertas,[scope+"index.html"]);
});
