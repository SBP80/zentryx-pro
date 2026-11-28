import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {runInNewContext} from "node:vm";
const root=new URL("../../",import.meta.url),scope="https://prueba.example.invalid/zentryx/";
const src=readFileSync(new URL("sw-avisos.js",root),"utf8");
const init=readFileSync(new URL("src/core/offline_inicio.js",root),"utf8");
const html=["app.html","index.html"].map(p=>readFileSync(new URL(p,root),"utf8"));
const paths=[...new Set(html.flatMap(h=>[...h.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g),...h.matchAll(/<link\b[^>]*rel="manifest"[^>]*href="([^"]+)"/g)].map(m=>m[1])))];
const assets=paths.map(p=>new URL(p,scope).href);
const name="zx-shell:"+scope+":3688-r10-transferencia";
function entorno(){
 const handlers={},stores=new Map(),calls=[];
 const st={offline:false,fallo:null,version:"3688"};
 const cache={async open(n){if(!stores.has(n))stores.set(n,new Map());const m=stores.get(n);return {async put(k,r){m.set(k,r);},async match(k){return m.get(k)?.clone();}};},async keys(){return [...stores.keys()];},async delete(n){return stores.delete(n);}};
 const self={registration:{scope},addEventListener(k,f){handlers[k]=f;}};
 async function fetch(req,opts){
  const url=typeof req==="string"?req:req.url;calls.push({url,opts});
  if(st.offline)throw Error("offline");
  if(st.fallo===url)return new Response("error",{status:404});
  const u=new URL(url),page=/\.html$/.test(u.pathname),manifest=u.pathname.endsWith("manifest.json");
  return new Response(page?'ZX_VERSION="'+st.version+'"':"recurso",{headers:{"content-type":page?"text/html":manifest?"application/json":"text/javascript"}});
 }
 runInNewContext(src,{self,URL,Response,AbortController,setTimeout,clearTimeout,caches:cache,fetch});
 async function ciclo(k){let tarea;handlers[k]({waitUntil(t){tarea=t;}});return tarea;}
 function pedir(url,mode="same-origin",method="GET",headers={}){let tarea;handlers.fetch({request:{url,mode,method,headers:new Headers(headers)},respondWith(t){tarea=t;}});return tarea;}
 return {st,stores,calls,ciclo,pedir};
}
test("01 todos los recursos de ambos HTML existen y se guardan con su query exacta",async()=>{
 const e=entorno();await e.ciclo("install");
 assert.deepEqual([...e.stores.get(name).keys()].sort(),[scope+"app.html",scope+"index.html",...assets].sort());
 for(const p of paths.filter(p=>!p.startsWith("https:")))assert.equal(existsSync(new URL(p.split("?")[0],root)),true,p);
 assert.ok(e.calls.every(c=>c.opts.credentials===(new URL(c.url).origin===new URL(scope).origin?"same-origin":"omit")));
 assert.ok(e.calls.every(c=>c.opts.redirect==="error"));
});
test("02 instalación incompleta o HTML de otra versión no activa caché parcial",async()=>{
 const e=entorno();e.stores.set("otra-app",new Map());e.st.fallo=assets[0];await assert.rejects(e.ciclo("install"));assert.equal(e.stores.has(name),false);assert.equal(e.stores.has("otra-app"),true);
 e.st.fallo=null;e.st.version="3679";await assert.rejects(e.ciclo("install"));assert.equal(e.stores.has(name),false);
});
test("03 arranque sin red, incluidos parámetros de sesión y scripts exactos",async()=>{
 const e=entorno();await e.ciclo("install");e.st.offline=true;
 for(const p of ["","index.html?expired=1&v=3688&t=42","app.html?v=3688&t=42"])assert.equal(await (await e.pedir(scope+p,"navigate")).text(),'ZX_VERSION="3688"');
 for(const url of assets)assert.equal(await (await e.pedir(url)).text(),"recurso");
});
test("04 API, escrituras, documentos, autorizaciones y peticiones dinámicas quedan fuera",async()=>{
 const e=entorno();for(const url of ["https://supabase.example.invalid/rest/v1/fichajes",scope+"documentos/privado.pdf",scope+"app.html?zx_version_probe=1",assets[0]+"&t=1",scope+"otra.html"])assert.equal(e.pedir(url),undefined);
 assert.equal(e.pedir(assets[0],"same-origin","POST"),undefined);
 assert.equal(e.pedir(assets[0],"same-origin","GET",{authorization:"Bearer ficticio"}),undefined);
 assert.equal(e.pedir(assets[0],"same-origin","GET",{range:"bytes=0-10"}),undefined);
 assert.equal(e.pedir("https://otra.invalid/index.html","navigate"),undefined);
 assert.equal(e.calls.length,0);
});
test("05 activación solo retira copias antiguas de su ámbito",async()=>{
 const e=entorno();await e.ciclo("install");e.stores.set("zx-shell:"+scope+":3679",new Map());e.stores.set("zx-shell:https://prueba.example.invalid/otra/:3679",new Map());e.stores.set("datos-locales",new Map());await e.ciclo("activate");assert.deepEqual([...e.stores.keys()].sort(),[name,"zx-shell:https://prueba.example.invalid/otra/:3679","datos-locales"].sort());
});
test("06 sin copia previa responde 503; en línea no oculta errores del servidor",async()=>{
 const e=entorno();e.st.offline=true;assert.equal((await e.pedir(scope+"app.html","navigate")).status,503);e.st.offline=false;e.st.fallo=scope+"app.html";assert.equal((await e.pedir(scope+"app.html","navigate")).status,404);
});
test("07 se registra mismo receptor sin tocar Push, nunca sustituye uno ajeno",async()=>{
 for(const [previo,online,esperado] of [[null,true,1],[{scope,active:{scriptURL:scope+"sw-avisos.js"}},true,1],[{scope,active:{scriptURL:scope+"otro.js"}},true,0],[null,false,0]]){
  const calls=[];let fn;const serviceWorker={async getRegistration(){return previo;},async register(url,opts){calls.push([url,opts.scope,opts.updateViaCache]);}};
  runInNewContext(init,{window:{isSecureContext:true,addEventListener(k,f){fn=f;}},document:{readyState:"loading"},navigator:{onLine:online,serviceWorker},location:{href:scope+"app.html"},URL,console});
  await fn();assert.equal(calls.length,esperado);if(esperado)assert.deepEqual(calls[0],[scope+"sw-avisos.js",scope,"none"]);
 }
});

test("08 actualizar una referencia no sobrescribe la copia anterior si falla la instalación",async()=>{
 const e=entorno(),anterior="zx-shell:"+scope+":3688",datos=new Map([[scope+"app.html",new Response("copia previa")]]);
 e.stores.set(anterior,datos);e.st.fallo=assets[0];await assert.rejects(e.ciclo("install"));
 assert.equal(e.stores.has(name),false);assert.equal(e.stores.get(anterior),datos);
 assert.equal(await datos.get(scope+"app.html").text(),"copia previa");
});
