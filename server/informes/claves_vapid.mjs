// Zentryx PRO - Claves VAPID V1. Exclusivamente servidor.
// La clave privada se genera en el servidor, se guarda cifrada y nunca se devuelve a HTTP.
import {createECDH} from "node:crypto";
import {Buffer} from "node:buffer";
const nombre="zx_avisos_vapid_v1";
function canon(v,n){
 if(typeof v!=="string"||!new RegExp("^[A-Za-z0-9_-]{"+Math.ceil(n*8/6)+"}$").test(v))throw Error("Clave VAPID no válida.");
 const b=Buffer.from(v,"base64url");
 if(b.length!==n||b.toString("base64url")!==v)throw Error("Clave VAPID no válida.");
 return b;
}
export function validarPar(v){
 if(v?.version!==1)throw Error("Versión de claves no válida.");
 const priv=canon(v.privada,32),pub=canon(v.publica,65);
 const e=createECDH("prime256v1");e.setPrivateKey(priv);
 if(!e.getPublicKey().equals(pub))throw Error("Las claves VAPID no coinciden.");
 return {version:1,publica:v.publica,privada:v.privada};
}
export function crearPar(){
 // generateKeys utiliza el generador criptográfico del runtime.
 const e=createECDH("prime256v1");e.generateKeys();
 const privada=e.getPrivateKey(),b=Buffer.alloc(32);privada.copy(b,32-privada.length);
 return validarPar({version:1,publica:e.getPublicKey().toString("base64url"),privada:b.toString("base64url")});
}
export function crearAlmacenClaves(db){
 if(!db||typeof db.begin!=="function"||typeof db.unsafe!=="function")throw Error("Almacén de claves no disponible.");
 async function leer(q){
  const r=await q.unsafe("select decrypted_secret from vault.decrypted_secrets where name=$1",[nombre]);
  if(r.length===0)return null;
  if(r.length!==1)throw Error("Registro de claves no único.");
  return validarPar(JSON.parse(r[0].decrypted_secret));
 }
 return Object.freeze({
  async estado(){const v=await leer(db);return v?{lista:true,publica:v.publica}:{lista:false};},
  async preparar(){
   return db.begin(async tx=>{
    await tx.unsafe("select pg_advisory_xact_lock(817301,1)");
    const anterior=await leer(tx);
    if(anterior)return {lista:true,publica:anterior.publica,creada:false};
    const r=await tx.unsafe("select not exists(select 1 from zx_avisos_privado.suscripciones) and not exists(select 1 from zx_avisos_privado.preferencias where habilitado) and not exists(select 1 from auth.users where raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb) and (select count(*) from auth.users where raw_app_meta_data ? 'zentryx_usuario_id')=1 as permitido");
    if(r[0]?.permitido!==true)throw Error("No se permite generar claves en este estado.");
    // Si no se pueden desactivar los parámetros de los logs, no guardar la clave.
    await tx.unsafe("set local log_parameter_max_length=0");
    await tx.unsafe("set local log_parameter_max_length_on_error=0");
    const par=crearPar();
    await tx.unsafe("select vault.create_secret($1,$2,$3)",[JSON.stringify(par),nombre,"Par Web Push Zentryx PRO. No rotar con dispositivos activos."]);
    const comprobado=await leer(tx);
    if(!comprobado||comprobado.publica!==par.publica)throw Error("No se ha confirmado el almacenamiento.");
    return {lista:true,publica:comprobado.publica,creada:true};
   });
  }
 });
}
