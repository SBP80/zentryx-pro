import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/ui/avisos_navegacion.js",import.meta.url),"utf8");
const origen="https://prueba.example.invalid/zentryx/sw-avisos.js";
function entorno(){
 const st={sesion:true,permiso:true,modulo:"trabajos",modal:false,confirmar:false,aperturas:[],alertas:[],btn:null,limpieza:null};
 const sw={addEventListener(k,f){this[k]=f;},removeEventListener(k){delete this[k];}};
 const doc={body:{classList:{contains(){return st.modal;}}},querySelectorAll(){return [];},
 getElementById(id){return id==="zx_topbar_actions"?{prepend(b){st.btn=b;}}:st.btn;},
 createElement(){return {style:{},setAttribute(){},remove(){st.btn=null;}};},addEventListener(k,f){this[k]=f;},removeEventListener(k){delete this[k];}};
 const window={ZENTRYX_sessionValid:()=>st.sesion,alert:m=>st.alertas.push(m),confirm:()=>st.confirmar};
 runInNewContext(src,{window,document:doc,navigator:{serviceWorker:sw},location:{href:"https://prueba.example.invalid/zentryx/app.html?v=3678"},URL});
 window.ZX_instalarNavegacionAvisos({puede:()=>st.permiso,moduloActual:()=>st.modulo,abrir:id=>{st.aperturas.push(id);return true;},registrarLimpieza:f=>st.limpieza=f});
 return {st,sw,doc,recibir:(scriptURL=origen,tipo="zx-aviso-fichaje")=>sw.message({source:{scriptURL},data:{tipo}})};
}
test("01 recibir un aviso no cambia el módulo ni abre formularios",()=>{
 const e=entorno();e.recibir();assert.equal(e.st.modulo,"trabajos");assert.equal(e.st.aperturas.length,0);assert.equal(e.st.btn.textContent,"Fichar");const b=e.st.btn;e.recibir();assert.equal(e.st.btn,b);
});
test("02 modal abierto bloquea cambio y confirmación cancelada conserva pantalla",()=>{
 const e=entorno();e.recibir();e.st.modal=true;e.st.btn.onclick();assert.equal(e.st.alertas.length,1);assert.equal(e.st.aperturas.length,0);e.st.modal=false;e.st.modulo="inicio";e.st.btn.onclick();assert.equal(e.st.aperturas.length,0);assert.ok(e.st.btn);
});
test("03 confirmación explícita abre Fichaje una sola vez",()=>{
 const e=entorno();e.recibir();e.st.modulo="inicio";e.st.confirmar=true;e.st.btn.onclick();assert.deepEqual(e.st.aperturas,["fichaje"]);assert.equal(e.st.btn,null);
});
test("04 sesión inválida y módulo desactivado bloquean el acceso",()=>{
 const e=entorno();e.st.sesion=false;e.recibir();assert.equal(e.st.btn,null);e.st.sesion=true;e.st.permiso=false;e.recibir();assert.equal(e.st.btn,null);e.st.permiso=true;e.recibir();e.st.sesion=false;e.st.btn.onclick();assert.equal(e.st.aperturas.length,0);assert.equal(e.st.btn,null);
});
test("05 origen ajeno o tipo desconocido no crea acceso",()=>{
 const e=entorno();e.recibir("https://otro.invalid/sw-avisos.js");e.recibir(origen,"otra-cosa");assert.equal(e.st.btn,null);
});
test("06 limpieza y navegación manual retiran el acceso",()=>{
 const e=entorno();e.recibir();e.st.modulo="fichaje";e.doc["zentryx:navigation"]();assert.equal(e.st.btn,null);e.recibir();assert.equal(e.st.btn,null);e.st.modulo="agenda";e.recibir();e.st.limpieza();assert.equal(e.st.btn,null);assert.equal(e.sw.message,undefined);
});

test("07 aviso no abandona módulos con posibles cambios pendientes",()=>{
 const e=entorno();e.recibir();e.st.confirmar=true;
 for(const modulo of ["trabajos","clientes","agenda","proyectos","vehiculos","usuarios","ajustes"]){e.st.modulo=modulo;e.st.btn.onclick();assert.equal(e.st.aperturas.length,0);}
 e.st.modulo="inicio";e.st.btn.onclick();assert.deepEqual(e.st.aperturas,["fichaje"]);
});
