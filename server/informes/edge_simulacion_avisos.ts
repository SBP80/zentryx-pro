// Zentryx PRO - Edge Function de simulación V1. No contiene código de envío.
import postgres from "npm:postgres@3.4.7";
import {crearSimuladorAvisos,crearEntradaSimulacion} from "./simulacion_avisos.mjs";
const url=Deno.env.get("SUPABASE_DB_URL");
const db=url?postgres(url,{prepare:false,max:2,connect_timeout:5,idle_timeout:10,connection:{statement_timeout:5000}}):null;
const pool={
 async query(sql:string,params:unknown[]=[]){
  if(!db)throw Error("DB no disponible");
  const rows=await db.unsafe(sql,params as never[]);
  return {rows:Array.from(rows)};
 },
 async connect(){
  if(!db)throw Error("DB no disponible");
  const c=await db.reserve();
  return {async query(sql:string,params:unknown[]=[]){
   const rows=await c.unsafe(sql,params as never[]);
   return {rows:Array.from(rows)};
  },release(){c.release();}};
 }
};
const entrada=crearEntradaSimulacion({simulador:crearSimuladorAvisos({pool}),async leerConfiguracion(){
 const r=await pool.query("select decrypted_secret from vault.decrypted_secrets where name=$1",["zx_avisos_cron_simulacion_v1"]);
 if(r.rows.length!==1)return null;
 return JSON.parse(String(r.rows[0].decrypted_secret));
}});
Deno.serve(entrada);
