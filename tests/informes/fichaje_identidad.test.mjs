import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/modules/fichaje.js",import.meta.url),"utf8");
const inicio=src.indexOf("function zxAbrirAvisosPersonales(){"),fin=src.indexOf("function zxAbrirRegistroSemanal(){",inicio);
assert.ok(inicio>=0&&fin>inicio);
const code=src.slice(inicio,fin);
function entorno(){
 let abierta=true;
 const elementos={},estado={local:{id:"u",empresa_id:"e",created_at:1},valida:true,segura:false,transporte:true,compatible:true,otpError:false,constancia:false},llamadas=[];
 const modal={get isConnected(){return abierta;},querySelector(id){return elementos[id]??={style:{},hidden:true,disabled:false,textContent:"",value:"",checkValidity(){return this.value.includes("@");}};}};
 const auth={async getSession(){return {data:{session:estado.segura?{user:{id:"u"}}:null}};},async solicitarCodigo(c){llamadas.push(["solicitar",c]);if(estado.otpError)throw Error("Fallo de correo");return {ok:true};},async verificarCodigo(c,k){llamadas.push(["verificar",c,k]);if(k!=="123456")throw Error("Código incorrecto");estado.segura=true;return {ok:true};}};
 const api={async estadoRegistroLocal(){return estado.constancia?{confirmada:1,vence:2}:null;},disponible:()=>estado.transporte,compatible:()=>estado.compatible,async preparar(){llamadas.push(["preparar"]);return {permiso:"default",async activar(){llamadas.push(["activar"]);return {ok:true,simulacion:true};},async desactivar(){return {ok:true};}};}};
 const window={ZX_AVISOS_DISPOSITIVOS:api,ZX_SESION_SEGURA_INFORMES:auth,ZENTRYX_sessionValid:()=>estado.valida};
 const ctx={window,document:{body:{insertAdjacentHTML(){abierta=true;}},getElementById:()=>modal},sesion:()=>estado.local,cerrarModal(){abierta=false;}};
 runInNewContext(code,ctx);
 const el=id=>elementos["#zx_aviso_"+id],abrir=()=>ctx.zxAbrirAvisosPersonales();
 return {el,abrir,estado,llamadas,window};
}
async function solicitar(e){e.el("correo").value="piloto@example.invalid";await e.el("codigo_enviar").onclick();}
async function verificar(e,k="123456"){e.el("codigo").value=k;await e.el("codigo_verificar").onclick();}
test("01 servicio desactivado no solicita identidad ni permiso",async()=>{const e=entorno();e.estado.transporte=false;await e.abrir();assert.equal(e.el("identidad").hidden,true);assert.equal(e.el("activar").hidden,true);assert.equal(e.llamadas.length,0);});
test("02 cuenta sin verificar muestra correo sin enviar mensajes automáticamente",async()=>{const e=entorno();await e.abrir();assert.equal(e.el("identidad").hidden,false);assert.equal(e.el("codigo_panel").hidden,true);assert.equal(e.el("activar").hidden,true);assert.equal(e.llamadas.length,0);});
test("03 correo inválido no solicita código",async()=>{const e=entorno();await e.abrir();e.el("correo").value="incorrecto";await e.el("codigo_enviar").onclick();assert.equal(e.llamadas.length,0);});
test("04 solicitud explícita muestra campo de código",async()=>{const e=entorno();await e.abrir();await solicitar(e);assert.equal(e.el("codigo_panel").hidden,false);assert.deepEqual(e.llamadas,[["solicitar","piloto@example.invalid"]]);});
test("05 código incorrecto no habilita avisos",async()=>{const e=entorno();await e.abrir();await solicitar(e);await verificar(e,"654321");assert.equal(e.el("activar").hidden,true);assert.equal(e.el("codigo").value,"");assert.equal(e.el("estado").textContent,"Código incorrecto");});
test("06 código válido abre registro pero no pide permiso automáticamente",async()=>{const e=entorno();await e.abrir();await solicitar(e);await verificar(e);assert.equal(e.el("identidad").hidden,true);assert.equal(e.el("correo").value,"");assert.equal(e.el("codigo").value,"");assert.equal(e.el("activar").hidden,false);assert.ok(!e.llamadas.some(x=>x[0]==="activar"));await e.el("activar").onclick();assert.equal(e.llamadas.at(-1)[0],"activar");});
test("07 cambiar correo invalida la solicitud anterior",async()=>{const e=entorno();await e.abrir();await solicitar(e);e.el("correo").value="otro@example.invalid";e.el("correo").oninput();await verificar(e);assert.equal(e.el("codigo_panel").hidden,true);assert.equal(e.llamadas.length,1);});
test("08 sesión habitual cambiada no permite verificar",async()=>{const e=entorno();await e.abrir();await solicitar(e);e.estado.local.created_at=2;await verificar(e);assert.equal(e.llamadas.length,1);});
test("09 error de correo no muestra código",async()=>{const e=entorno();e.estado.otpError=true;await e.abrir();await solicitar(e);assert.equal(e.el("codigo_panel").hidden,true);assert.equal(e.el("estado").textContent,"Fallo de correo");});
test("10 cuenta ya verificada conserva acceso previo a registro",async()=>{const e=entorno();e.estado.segura=true;await e.abrir();assert.equal(e.el("identidad").hidden,true);assert.equal(e.el("activar").hidden,false);assert.deepEqual(e.llamadas,[["preparar"]]);});
test("11 cierre elimina correo y código de la pantalla",async()=>{const e=entorno();await e.abrir();await solicitar(e);e.el("codigo").value="123456";e.el("cerrar").onclick();assert.equal(e.el("correo").value,"");assert.equal(e.el("codigo").value,"");});

test("12 registro local confirmado no pide código al consultar",async()=>{
 const e=entorno();e.estado.constancia=true;await e.abrir();
 assert.equal(e.el("identidad").hidden,true);assert.equal(e.el("activar").hidden,true);assert.equal(e.el("revisar").textContent,"Gestionar notificaciones");assert.match(e.el("estado").textContent,/no se ha consultado/);assert.equal(e.llamadas.length,0);
 await e.el("revisar").onclick();assert.equal(e.el("identidad").hidden,false);assert.equal(e.llamadas.length,0);
});
