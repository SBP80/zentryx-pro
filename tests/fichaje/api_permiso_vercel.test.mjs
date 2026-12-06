import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {configuracion,crearHandler} from "../../api/fichaje/permiso-local.mjs";
const key=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const host="zentryx-fichaje-cloud-pruebas-abc123-zx-proyectos-pruebas.vercel.app",origen="https://"+host;
const env={VERCEL_ENV:"preview",VERCEL_URL:host,ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_FICHAJE_DB_CA:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",ZX_FICHAJE_DB_RETOS:"1".repeat(64),ZX_FICHAJE_FIRMA_PKCS8_HEX:key.privateKey.export({format:"der",type:"pkcs8"}).toString("hex"),ZX_FICHAJE_AUTH_PUBLICA:"sb_publishable_fixture",ZX_FICHAJE_EMISION_ACTIVA:"1"};
const ruta=origen+"/api/fichaje/permiso-local";
class Client{constructor(){throw Error("La prueba pública nunca debe abrir la BD");}}
const fetcher=async()=>{throw Error("Sin conexión real");};
test("configuración rechaza producción, origen ajeno y credenciales ausentes",()=>{assert.equal(configuracion(env).db.user,"zx_fichaje_retos_prueba.vgjojudvojnhmnmmlhnz");for(const cambio of [{VERCEL_ENV:"production"},{ZX_FICHAJE_PRUEBAS_REF:"idtaamivqbiuxtjywuux"},{VERCEL_URL:"otro.vercel.app"},{ZX_FICHAJE_DB_RETOS:""},{ZX_FICHAJE_FIRMA_PKCS8_HEX:""},{ZX_FICHAJE_DB_HOST:"otro.invalid"}])assert.throws(()=>configuracion({...env,...cambio}));});
test("clave pública corresponde a clave configurada, nunca devuelve secretos",async()=>{const h=await crearHandler({env,Client,fetcher});const r=await h(new Request(ruta));assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store, private");assert.deepEqual(await r.json(),{version:1,codigo:"ZX_EMISOR_PUBLICO",emisorId:"zx-fichaje-pruebas-1",origen,claveEmisorSPKI:key.publicKey.export({format:"der",type:"spki"}).toString("base64url")});});
test("desactivado no publica clave ni emite, petición sin token no entra en BD",async()=>{const des=await crearHandler({env:{...env,ZX_FICHAJE_EMISION_ACTIVA:"0"},Client,fetcher});assert.equal((await des(new Request(ruta))).status,503);const h=await crearHandler({env,Client,fetcher});assert.equal((await h(new Request(ruta,{method:"POST",headers:{origin:origen,"content-type":"application/json"},body:"{}"}))).status,401);});
test("clave incorrecta no inicia el servicio",async()=>{await assert.rejects(crearHandler({env:{...env,ZX_FICHAJE_FIRMA_PKCS8_HEX:"abcd"},Client,fetcher}));});
