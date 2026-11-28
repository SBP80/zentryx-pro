// V1001. Solo usar con una instancia Supabase local desechable.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
export async function verificarAuditoriaPermisos(pool){
 const sql=await readFile(new URL("./auditoria_permisos.sql",import.meta.url),"utf8");
 const res=await pool.query(sql,["public"]);
 const tablas=new Set(["usuarios","config_empresa","jornadas","fichajes","horas_extra_pro","agenda_eventos"]);
 const protegidos=res.rows.filter(x=>tablas.has(x.objeto));
 assert.equal(protegidos.length,48);
 assert.ok(protegidos.every(x=>x.diagnostico==="SIN_PERMISO"),"Las seis tablas del servidor no permiten acceso directo a los dos roles del navegador");
 // El esquema ficticio se crea y elimina dentro de la misma transacción.
 await pool.query("BEGIN");
 try{
  await pool.query(`
    CREATE SCHEMA zx_auditoria_fixture;
    GRANT USAGE ON SCHEMA zx_auditoria_fixture TO anon,authenticated;
    CREATE TABLE zx_auditoria_fixture.sin_rls(id integer PRIMARY KEY);
    CREATE TABLE zx_auditoria_fixture.abierta(id integer PRIMARY KEY);
    CREATE TABLE zx_auditoria_fixture.cerrada(id integer PRIMARY KEY);
    CREATE TABLE zx_auditoria_fixture.restringida(id integer PRIMARY KEY);
    CREATE TABLE zx_auditoria_fixture.condicional(id integer PRIMARY KEY);
    CREATE TABLE zx_auditoria_fixture.columna(id integer PRIMARY KEY,privado text);
    CREATE TABLE zx_auditoria_fixture.denegada(id integer PRIMARY KEY);
    ALTER TABLE zx_auditoria_fixture.abierta ENABLE ROW LEVEL SECURITY;
    ALTER TABLE zx_auditoria_fixture.cerrada ENABLE ROW LEVEL SECURITY;
    ALTER TABLE zx_auditoria_fixture.restringida ENABLE ROW LEVEL SECURITY;
    ALTER TABLE zx_auditoria_fixture.condicional ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON zx_auditoria_fixture.sin_rls,zx_auditoria_fixture.abierta,zx_auditoria_fixture.cerrada,zx_auditoria_fixture.restringida,zx_auditoria_fixture.condicional TO anon;
    GRANT SELECT(id) ON zx_auditoria_fixture.columna TO anon;
    GRANT INSERT,UPDATE,DELETE ON zx_auditoria_fixture.abierta TO anon;
    CREATE POLICY abierta ON zx_auditoria_fixture.abierta FOR ALL TO PUBLIC USING(true) WITH CHECK(true);
    CREATE POLICY abierta ON zx_auditoria_fixture.restringida FOR SELECT TO anon USING(true);
    CREATE POLICY limite ON zx_auditoria_fixture.restringida AS RESTRICTIVE FOR SELECT TO anon USING(id=1);
    CREATE POLICY limite ON zx_auditoria_fixture.condicional FOR SELECT TO anon USING(id=1);
    CREATE VIEW zx_auditoria_fixture.vista AS SELECT id FROM zx_auditoria_fixture.sin_rls;
    CREATE VIEW zx_auditoria_fixture.invocador WITH (security_invoker=true) AS SELECT id FROM zx_auditoria_fixture.sin_rls;
    GRANT SELECT ON zx_auditoria_fixture.vista,zx_auditoria_fixture.invocador TO anon;
  `);
  const {rows}=await pool.query(sql,["zx_auditoria_fixture"]);
  const caso=(objeto,accion="SELECT",rol="anon")=>rows.find(x=>x.objeto===objeto&&x.accion===accion&&x.rol===rol);
  assert.equal(caso("sin_rls").diagnostico,"RLS_DESACTIVADA");
  for(const accion of ["SELECT","INSERT","UPDATE","DELETE"])assert.equal(caso("abierta",accion).diagnostico,"POLITICA_INCONDICIONAL");
  assert.equal(caso("cerrada").diagnostico,"RLS_SIN_POLITICA_PERMISIVA");
  assert.equal(caso("restringida").diagnostico,"POLITICA_REVISAR");
  assert.equal(caso("condicional").diagnostico,"POLITICA_REVISAR");
  assert.equal(caso("columna").diagnostico,"RLS_DESACTIVADA");
  assert.equal(caso("columna").permiso_tabla,false);assert.equal(caso("columna").permiso_columna,true);
  assert.equal(caso("denegada").diagnostico,"SIN_PERMISO");
  assert.equal(caso("sin_rls","SELECT","authenticated").diagnostico,"SIN_PERMISO");
  assert.equal(caso("vista").diagnostico,"VISTA_DEFINIDOR_REVISAR");
  assert.equal(caso("invocador").diagnostico,"VISTA_INVOCADOR_REVISAR");
 }finally{await pool.query("ROLLBACK");}
 assert.equal((await pool.query("select to_regnamespace('zx_auditoria_fixture') is null as eliminado")).rows[0].eliminado,true);
 console.log("OK: auditoría de permisos sin leer filas, detecta RLS ausente, política incondicional, privilegios por columna, vistas y políticas restrictivas; seis tablas del servidor cerradas.");
}
