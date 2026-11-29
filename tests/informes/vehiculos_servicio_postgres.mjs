// V1002. PostgreSQL desechable de CI; sin URL ni credenciales externas.
// Ejecuta el servicio real, la función SQL privada y el autorizador real.
// Auth se simula; no valida todavía un token emitido por Supabase Cloud.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
import {crearServicioTransferencia} from "../../server/vehiculos/transferir.mjs";
import {crearAutorizacionVehiculos} from "../../server/vehiculos/autorizar.mjs";
const db={host:"127.0.0.1",port:5432,database:"zx_vehiculos_fixture",user:"zx_prueba",password:"zx_prueba_local",ssl:false,connectionTimeoutMillis:5000};
const admin=new pg.Client(db),basePool=new pg.Pool({...db,max:8});
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const empresa="empresa-ficticia";
const i={verificado:true,propietario:id(1),usuario_id:id(2),empresa_id:empresa};
const p={operacion_id:id(3),vehiculo_id:id(4),uso_anterior_id:id(5),usuario_nuevo_id:id(6),km:110,motivo:"Entrega",lat:40,lng:-3,dispositivo:"Prueba"};
const rol="zx_vehiculos_servidor_fixture";
const consulta=async(q,args=[])=>admin.query(q,args);
const pool={
 async connect(){
  const c=await basePool.connect();
  try{await c.query("set role zx_vehiculos_servidor_fixture");}catch(e){c.release(true);throw e;}
  return {
   query:(q,args)=>c.query(q,args),
   async release(descartar=false){
    if(descartar){c.release(true);return;}
    try{await c.query("reset role");c.release();}catch(_){c.release(true);}
   }
  };
 },
 async query(q,args){const c=await this.connect();try{return await c.query(q,args);}finally{await c.release();}}
};
const autorizar=crearAutorizacionVehiculos(pool);
let vigente=true;
const autenticar=async token=>token==="token-ficticio"&&vigente&&await autorizar({identidad:i,trabajador:{id:i.usuario_id,empresa_id:empresa}})?i:null;
const servicio=crearServicioTransferencia({pool,autenticar});
async function preparar(){
 assert.equal((await consulta("select current_database() as db")).rows[0].db,"zx_vehiculos_fixture");
 assert.equal((await consulta("select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')")).rows[0].n,0);
 assert.equal((await consulta("select to_regnamespace('zx_vehiculos_privado') is null as libre")).rows[0].libre,true);
 const f=await readFile(new URL("./vehiculos_transferencia_atomica_v1001.sql",import.meta.url),"utf8");
 const n=f.indexOf("create function zx_vehiculos_prueba.transferir(");
 assert.ok(n>0);
 const esquema=f.slice(0,n).replace(/zx_vehiculos_prueba\.(vehiculos|usos_vehiculos|transferencias_vehiculos)\b/g,"public.$1")
 .replace("revoke all on all tables in schema zx_vehiculos_prueba from public, anon, authenticated;","revoke all on public.vehiculos,public.usos_vehiculos,public.transferencias_vehiculos from public,anon,authenticated;");
 await consulta(esquema);
 await consulta(`
 create table public.usuarios(id uuid primary key,empresa_id text not null,nombre text,usuario text,activo boolean,estado text,rol text,permisos jsonb);
 create table public.config_empresa(empresa_id text primary key,modulos jsonb);
 create table public.vehiculos_auditoria(id uuid primary key default gen_random_uuid(),vehiculo_id text,matricula text,accion text,usuario_id text,usuario text,fecha timestamptz default now(),datos jsonb);
 alter table public.vehiculos_auditoria enable row level security;
 revoke all on public.vehiculos_auditoria from public,anon,authenticated;
 alter table public.usuarios enable row level security;
 alter table public.config_empresa enable row level security;
 revoke all on public.usuarios,public.config_empresa from public,anon,authenticated;
 `);
 const candidato=await readFile(new URL("../../sql/pruebas/SQL_VEHICULOS_TRANSFERENCIA_PRIVADA_V2.sql",import.meta.url),"utf8");
 await consulta(candidato);
 // Rol exclusivo del servidor ficticio; no se concede a roles del navegador.
 await consulta(`
 create role zx_vehiculos_servidor_fixture nologin noinherit;
 grant usage on schema public,zx_vehiculos_privado to zx_vehiculos_servidor_fixture;
 grant select on public.usuarios,public.config_empresa,public.vehiculos,public.usos_vehiculos,public.transferencias_vehiculos,public.vehiculos_auditoria to zx_vehiculos_servidor_fixture;
 grant update on public.vehiculos,public.usos_vehiculos to zx_vehiculos_servidor_fixture;
 grant insert on public.usos_vehiculos,public.transferencias_vehiculos,public.vehiculos_auditoria to zx_vehiculos_servidor_fixture;
 grant execute on function zx_vehiculos_privado.transferir(uuid,uuid,uuid,text,text,text,text,text,numeric,text,double precision,double precision,text) to zx_vehiculos_servidor_fixture;
 create policy zx_vehiculos_ci_select on public.usuarios for select to zx_vehiculos_servidor_fixture using(true);
 create policy zx_vehiculos_ci_config on public.config_empresa for select to zx_vehiculos_servidor_fixture using(true);
 -- PostgreSQL exige permiso UPDATE para SELECT FOR SHARE.
 -- Conceder únicamente la columna id y permitir el bloqueo de la fila.
 -- El WITH CHECK false debe impedir toda modificación real.
 grant update(id) on public.usuarios to zx_vehiculos_servidor_fixture;
 grant update(empresa_id) on public.config_empresa to zx_vehiculos_servidor_fixture;
 create policy zx_config_ci_bloqueo on public.config_empresa for update to zx_vehiculos_servidor_fixture using(true) with check(false);
 create policy zx_auditoria_ci_select on public.vehiculos_auditoria for select to zx_vehiculos_servidor_fixture using(true);
 create policy zx_auditoria_ci_insert on public.vehiculos_auditoria for insert to zx_vehiculos_servidor_fixture with check(true);
 create policy zx_vehiculos_ci_bloqueo on public.usuarios for update to zx_vehiculos_servidor_fixture using(true) with check(false);
 create policy zx_vehiculos_ci_operaciones on public.vehiculos for all to zx_vehiculos_servidor_fixture using(true) with check(true);
 create policy zx_usos_ci_operaciones on public.usos_vehiculos for all to zx_vehiculos_servidor_fixture using(true) with check(true);
 create policy zx_transferencias_ci_operaciones on public.transferencias_vehiculos for all to zx_vehiculos_servidor_fixture using(true) with check(true);
 commit;
 `);
 await consulta("insert into public.config_empresa values($1,'{\"vehiculos\":true}')",[empresa]);
 await consulta("insert into public.usuarios values($1,$3,'Responsable','responsable',true,'Activo','operario','{\"modulos\":{\"vehiculos\":true}}'),($2,$3,'Receptor real','receptor',true,'Activo','operario','{\"modulos\":{\"vehiculos\":true}}')",[i.usuario_id,p.usuario_nuevo_id,empresa]);
}
async function semilla(veh,uso){
 await consulta("insert into public.vehiculos(id,empresa_id,matricula,km_actual,uso_actual_id,usuario_actual_id,usuario_actual_nombre,estado_flota,en_uso) values($1,$2,'0000ZZZ',100,$3,$4,'Responsable','en_uso',true)",[veh,empresa,uso,i.usuario_id]);
 await consulta("insert into public.usos_vehiculos(id,empresa_id,vehiculo_id,usuario_id,usuario,nombre_usuario,km_inicio,tipo_uso) values($1,$2,$3,$4,'responsable','Responsable',90,'laboral')",[uso,empresa,veh,i.usuario_id]);
}
async function estado(veh){
 return (await consulta("select v.usuario_actual_id,v.km_actual,v.uso_actual_id,(select count(*)::int from public.usos_vehiculos u where u.vehiculo_id=v.id::text and u.estado in ('en_uso','pendiente_devolucion')) as abiertos,(select count(*)::int from public.transferencias_vehiculos t where t.vehiculo_id=v.id::text) as transferencias from public.vehiculos v where v.id=$1",[veh])).rows[0];
}
try{
 await admin.connect();await preparar();
 assert.equal((await pool.query("select current_user as rol")).rows[0].rol,rol);
 assert.equal(await autorizar({identidad:i,trabajador:{id:i.usuario_id,empresa_id:empresa}}),true);
 assert.equal((await pool.query("select id from public.usuarios where id=$1 for share",[p.usuario_nuevo_id])).rows.length,1);
 await assert.rejects(pool.query("update public.usuarios set id=id where id=$1",[p.usuario_nuevo_id]),e=>e.code==="42501");
 await assert.rejects(pool.query("update public.usuarios set nombre='Falso' where id=$1",[p.usuario_nuevo_id]),e=>e.code==="42501");
 assert.equal((await consulta("select nombre from public.usuarios where id=$1",[p.usuario_nuevo_id])).rows[0].nombre,"Receptor real");
 console.log("OK rol restringido: bloqueo permitido, edición de usuarios denegada");
 await semilla(p.vehiculo_id,p.uso_anterior_id);
 const r=await servicio("token-ficticio",p);
 assert.equal(r.ok,true);
 assert.deepEqual(await estado(p.vehiculo_id),{usuario_actual_id:p.usuario_nuevo_id,km_actual:110,uso_actual_id:r.uso_nuevo_id,abiertos:1,transferencias:1});
 assert.equal((await consulta("select nombre_nuevo from public.transferencias_vehiculos where id=$1",[p.operacion_id])).rows[0].nombre_nuevo,"Receptor real");
 await consulta("update public.usuarios set nombre='Nuevo nombre' where id=$1",[p.usuario_nuevo_id]);
 assert.deepEqual(await servicio("token-ficticio",p),r);
 await assert.rejects(servicio("token-ficticio",{...p,km:120}),e=>e.codigo==="ZX_CONFLICTO_REMOTO");
 assert.equal((await consulta("select usuario_id from public.vehiculos_auditoria where id=$1",[p.operacion_id])).rows[0].usuario_id,i.usuario_id);
 console.log("OK transferencia real, auditoría y recibo estable aunque cambie el nombre");
 const p2={...p,operacion_id:id(13),vehiculo_id:id(14),uso_anterior_id:id(15)};
 await semilla(p2.vehiculo_id,p2.uso_anterior_id);
 const dobles=await Promise.all([servicio("token-ficticio",p2),servicio("token-ficticio",p2)]);
 assert.deepEqual(dobles[0],dobles[1]);assert.equal((await estado(p2.vehiculo_id)).transferencias,1);
 console.log("OK dos solicitudes desde el servicio, sin duplicados");
 const p3={...p,operacion_id:id(23),vehiculo_id:id(24),uso_anterior_id:id(25)};
 await semilla(p3.vehiculo_id,p3.uso_anterior_id);
 let n=0;
 const revocar=crearServicioTransferencia({pool,autenticar:async t=>++n===1?autenticar(t):null});
 await assert.rejects(revocar("token-ficticio",p3),e=>e.codigo==="ZX_ACCESO_DENEGADO");
 assert.deepEqual(await estado(p3.vehiculo_id),{usuario_actual_id:i.usuario_id,km_actual:100,uso_actual_id:p3.uso_anterior_id,abiertos:1,transferencias:0});
 assert.equal((await consulta("select count(*)::int as n from public.vehiculos_auditoria where id=$1",[p3.operacion_id])).rows[0].n,0);
 vigente=false;await assert.rejects(servicio("token-ficticio",p3),e=>e.codigo==="ZX_ACCESO_DENEGADO");
 console.log("OK revocación antes del commit: rollback completo");
}finally{
 await basePool.end();await admin.end();
}
