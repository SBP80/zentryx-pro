// V1001 - Adaptador de ejecución de Vercel. El módulo pg se carga solo si se habilita Cloud.
import {crearEntradaCloud} from "./entrada_cloud.mjs";
import {crearServidorFichajePruebas} from "./arranque_cloud.mjs";
const atender=crearEntradaCloud({env:process.env,arrancar:async()=>{
 const {Pool}=await import("pg");
 return crearServidorFichajePruebas({env:process.env,crearPool:opciones=>{
  const pool=new Pool(opciones);
  // No imprimir detalles que puedan incluir información de conexión.
  pool.on("error",()=>{});
  return pool;
 }});
}});
export {atender};
