import assert from "node:assert/strict";
import {diagnosticoDispositivo} from "../src/core/diagnostico_dispositivo.mjs";
const prod="https://idtaamivqbiuxtjywuux.supabase.co",pruebas="https://vgjojudvojnhmnmmlhnz.supabase.co";
const w={ZX_VERSION:"3678",document:{title:"Zentryx PRO V3678 · Pruebas"},ZENTRYX_BACKEND_CONFIG:{url:prod,publishableKey:"NO_EXPORTAR_CLAVE"},sb:{supabaseUrl:prod,token:"NO_EXPORTAR_TOKEN"},navigator:{onLine:true,standalone:true,userAgent:"NO_EXPORTAR_AGENTE",serviceWorker:{controller:{scriptURL:"NO_EXPORTAR_URL"}}},ZENTRYX_BACKEND:{status:()=>({version:"3123",online:true,pending:3,meta:{usuario:"NO_EXPORTAR_USUARIO",error:"NO_EXPORTAR_ERROR"}})},location:{href:"NO_EXPORTAR_UBICACION"},get localStorage(){throw Error("No consultar almacenamiento");}};
let r=diagnosticoDispositivo(w);
assert.equal(r.entorno_estado,"discrepancia");assert.equal(r.entorno_declarado,"pruebas");assert.equal(r.entorno_cliente,"produccion");assert.equal(r.entorno_configurado,"produccion");assert.equal(r.version_coincide,true);assert.equal(r.modo,"instalada");assert.equal(r.pendientes,3);assert.equal(r.servicio_worker,"controla_pagina");
assert.ok(!/NO_EXPORTAR|supabase\.co|idtaam|vgjojud/.test(JSON.stringify(r)));
console.log("OK detecta Pruebas con configuración y cliente de Producción; no exporta datos privados");
w.ZENTRYX_BACKEND_CONFIG.url=pruebas;w.sb.supabaseUrl=pruebas;w.navigator.standalone=false;w.navigator.onLine=false;w.navigator.serviceWorker={controller:null};w.ZENTRYX_BACKEND.status=()=>({version:"3123",online:false,pending:0});
r=diagnosticoDispositivo(w);assert.equal(r.entorno_estado,"coincide");assert.equal(r.modo,"navegador");assert.equal(r.conexion_dispositivo,false);assert.equal(r.conexion_backend,false);assert.equal(r.estado_cola,"sin_pendientes");assert.equal(r.servicio_worker,"sin_control");
w.sb.supabaseUrl=prod;assert.equal(diagnosticoDispositivo(w).entorno_estado,"discrepancia");
w.sb.supabaseUrl=pruebas+"?token=secreto";assert.equal(diagnosticoDispositivo(w).entorno_estado,"sin_confirmar");
w.document.title="Zentryx PRO V3677 · Pruebas";assert.equal(diagnosticoDispositivo(w).version_coincide,false);
console.log("OK distingue cliente real, configuración, versiones, conexión y cola");
w.ZENTRYX_BACKEND.status=()=>{throw Error("NO_EXPORTAR_ERROR");};r=diagnosticoDispositivo(w);assert.equal(r.pendientes,null);assert.equal(r.estado_cola,"desconocido");
for(const v of [-1,NaN,"0",null,1.5,Infinity]){w.ZENTRYX_BACKEND.status=()=>({pending:v});assert.equal(diagnosticoDispositivo(w).pendientes,null);}
r=diagnosticoDispositivo({});assert.equal(r.version_app,null);assert.equal(r.entorno_estado,"sin_confirmar");assert.equal(r.estado_cola,"desconocido");assert.equal(r.modo,"desconocido");
assert.equal(diagnosticoDispositivo({navigator:{standalone:false},matchMedia:()=>({matches:true})}).modo,"instalada");
console.log("OK valores desconocidos no se confunden con cero; sin acceso a datos personales ni red");
