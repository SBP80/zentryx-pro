import test from "node:test";
import assert from "node:assert/strict";
import {crearHandler} from "../../api/fichaje/pausas.mjs";
const host="zentryx-fichaje-cloud-pruebas-fixture-zx-proyectos-pruebas.vercel.app";
const env={VERCEL_ENV:"preview",VERCEL_URL:host,ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_FICHAJE_DB_CA:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",ZX_FICHAJE_DB_TRANSPORTE_PAUSAS:"a".repeat(64),ZX_FICHAJE_AUTH_PUBLICA:"sb_publishable_fixture"};
const Client=class{constructor(){throw Error("no debe conectar");}};
const fetcher=async()=>{throw Error("no debe consultar");};
const decodificar=()=>{throw Error("token inválido")};
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const base={method:"POST",url:"/api/fichaje/pausas",headers:{host,origin:"https://"+host,"content-type":"application/json",authorization:"Bearer a.b.c"},body:{jornada_id:id(1),operacion_id:id(2),previo_id:id(3),tipo:"inicio_descanso",fecha:"2026-12-06T09:00:00.000Z"}};
function responder(){return {headers:{},setHeader(k,v){this.headers[k]=v},status(v){this.statusCode=v;return this},json(b){this.body=b;return this}}}
async function call(req,e=env){const res=responder();await crearHandler({env:e,Client,fetcher,decodificar})(req,res);return res;}
test("solo entorno preview exacto",()=>assert.throws(()=>crearHandler({env:{...env,VERCEL_ENV:"production"},Client,fetcher,decodificar})));
for(const [nombre,req,status,codigo] of [
 ["GET",{...base,method:"GET"},405,"ZX_METODO_INVALIDO"],
 ["origen ajeno",{...base,headers:{...base.headers,origin:"https://otro.example"}},403,"ZX_ORIGEN_INVALIDO"],
 ["sin autorización",{...base,headers:{...base.headers,authorization:undefined}},401,"ZX_SESION_INVALIDA"],
 ["tamaño real",{...base,body:"x".repeat(4097)},413,"ZX_PETICION_INVALIDA"],
 ["envío bloqueado por defecto",base,409,"ZX_PAUSAS_DESACTIVADAS"],
 ["sesión falsa incluso habilitado",base,401,"ZX_SESION_INVALIDA"]
])test(nombre,async()=>{const r=await call(req,nombre.startsWith("sesión falsa")?{...env,ZX_FICHAJE_PAUSAS_ACTIVAS:"1"}:env);assert.equal(r.statusCode,status);assert.equal(r.body.codigo,codigo);assert.equal(r.headers["Cache-Control"],"no-store, private");});
