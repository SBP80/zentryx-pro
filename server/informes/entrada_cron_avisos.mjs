// Zentryx PRO - Entrada cron de avisos V1. Configuración privada y cerrada por defecto.
import {timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const igual=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const salida=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export function permisoEnvio(cfg,ahora){
 const fin=Date.parse(cfg?.hasta);
 return cfg?.modo==="piloto"&&hex(cfg.token)&&hex(cfg.huella)&&Number.isFinite(ahora)&&Number.isFinite(fin)&&fin>ahora&&fin-ahora<=7*86400000;
}
export function crearEntradaCronAvisos({leerConfiguracion,preparar,reloj=Date.now}){
 if(![leerConfiguracion,preparar,reloj].every(x=>typeof x==="function"))throw Error("Cron no configurado.");
 return async req=>{
  if(req.method!=="POST"||req.headers.has("origin")||new URL(req.url).search)return salida(405,{ok:false});
  const token=req.headers.get("x-zx-cron-token");
  if(!hex(token))return salida(401,{ok:false});
  try{
   const cfg=await leerConfiguracion();
   if(!igual(token,cfg?.token)||!hex(cfg?.huella))return salida(401,{ok:false});
   if(cfg.modo!=="desactivado"&&!permisoEnvio(cfg,reloj()))return salida(409,{ok:false,estado:"bloqueado"});
   const activo=permisoEnvio(cfg,reloj());
   const sigueAutorizado=async()=>{
    const actual=await leerConfiguracion();
    return igual(actual?.token,cfg.token)&&igual(actual?.huella,cfg.huella)&&actual.hasta===cfg.hasta&&permisoEnvio(actual,reloj());
   };
   const servicio=await preparar({huella:cfg.huella,activo,sigueAutorizado});
   if(!servicio||typeof servicio.ejecutar!=="function")return salida(503,{ok:false,estado:"no_preparado"});
   if(!activo)return salida(200,{ok:true,version:1,estado:"desactivado",preparado:true});
   if(!await sigueAutorizado())return salida(409,{ok:false,estado:"bloqueado"});
   const r=await servicio.ejecutar();
   // Nunca devolver claves, mensajes, identidad ni detalles de errores.
   const valido=r&&r.estado==="completado"&&["trabajadores","omitidos","aceptados","fallidos","inciertos","errores"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0);
   if(!valido)return salida(503,{ok:false,estado:"ciclo_no_completado"});
   return salida(r.errores||r.inciertos||r.fallidos?503:200,{ok:!(r.errores||r.inciertos||r.fallidos),version:1,estado:r.estado,trabajadores:r.trabajadores,omitidos:r.omitidos,aceptados:r.aceptados,fallidos:r.fallidos,inciertos:r.inciertos,errores:r.errores});
  }catch(_){return salida(503,{ok:false,estado:"no_disponible"});}
 };
}
