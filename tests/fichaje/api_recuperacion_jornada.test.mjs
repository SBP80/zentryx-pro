import test from "node:test";
import assert from "node:assert/strict";
import {crearHandler} from "../../api/fichaje/recuperacion-jornada.mjs";
const host="zentryx-fichaje-cloud-pruebas-fixture-zx-proyectos-pruebas.vercel.app";
const env={VERCEL_ENV:"preview",VERCEL_URL:host,ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_FICHAJE_DB_CA:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",ZX_FICHAJE_DB_IMPORTACION:"fixture",ZX_FICHAJE_AUTH_PUBLICA:"sb_publishable_fixture"};
const Client=class{constructor(){throw Error("no debe conectar");}};
const fetcher=async()=>{throw Error("no debe consultar");};
const decodificar=()=>{throw Error("token inválido")};
const base={method:"POST",url:"/api/fichaje/recuperacion-jornada",headers:{host,origin:"https://"+host,"content-type":"application/json",authorization:"Bearer a.b.c"},body:{accion:"confirmar",jornada:{},huella:"a".repeat(64),revision:1}};
function responder(){return {headers:{},setHeader(k,v){this.headers[k]=v},status(v){this.statusCode=v;return this},json(b){this.body=b;return this}}}
async function call(req,e=env){const res=responder();await crearHandler({env:e,Client,fetcher,decodificar})(req,res);return res;}
test("solo entorno preview exacto",()=>assert.throws(()=>crearHandler({env:{...env,VERCEL_ENV:"production"},Client,fetcher,decodificar})));
for(const [nombre,req,status,codigo] of [
 ["GET",{...base,method:"GET"},405,"ZX_METODO_INVALIDO"],
 ["host ajeno",{...base,headers:{...base.headers,host:"otro.example"}},400,"ZX_PETICION_INVALIDA"],
 ["origen ajeno",{...base,headers:{...base.headers,origin:"https://otro.example"}},403,"ZX_ORIGEN_INVALIDO"],
 ["sin autorización",{...base,headers:{...base.headers,authorization:undefined}},401,"ZX_SESION_INVALIDA"],
 ["tamaño real",{...base,body:"x".repeat(70001)},413,"ZX_PETICION_INVALIDA"],
 ["escritura bloqueada por defecto",base,409,"ZX_CONFIRMACION_DESACTIVADA"],
 ["sesión falsa incluso habilitado",base,401,"ZX_SESION_INVALIDA"]
])test(nombre,async()=>{const r=await call(req,nombre.startsWith("sesión falsa")?{...env,ZX_FICHAJE_RECUPERACION_ACTIVA:"1"}:env);assert.equal(r.statusCode,status);assert.equal(r.body.codigo,codigo);assert.equal(r.headers["Cache-Control"],"no-store, private");});
