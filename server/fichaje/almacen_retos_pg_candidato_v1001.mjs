// Adaptador candidato PostgreSQL. Requiere tabla privada y rol exclusivo revisados.
// No instala SQL ni se conecta por sí mismo a ninguna base. Sin datos reales.
export const ZX_VERSION="1001";
const fallo=()=>Object.assign(Error("ZX_EMISION_DENEGADA"),{codigo:"ZX_EMISION_DENEGADA"});
export function crearAlmacenRetosPG({conectar}){
 if(typeof conectar!=="function")throw fallo();
 async function ejecutar(fn){
  let db,trans=false;
  try{
   db=await conectar();await db.query("BEGIN");trans=true;
   await db.query("SET LOCAL statement_timeout = '4s'");await db.query("SET LOCAL lock_timeout = '2s'");
   const rol=(await db.query("SELECT current_user AS rol, session_user AS login")).rows[0];
   if(rol?.rol!=="zx_fichaje_retos_prueba"||rol.login!==rol.rol)throw fallo();
   const r=await fn(db);await db.query("COMMIT");trans=false;return r;
  }catch{if(trans&&db)try{await db.query("ROLLBACK");}catch{}throw fallo();}
  finally{if(db)try{await db.end();}catch{}}
 }
 async function guardar(r,t){return ejecutar(async db=>{
  // Serializar altas por cuenta. El límite global evita acumulación en el laboratorio.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('zx_retos_fixture_v1',0))");
  await db.query("DELETE FROM zx_fichaje_retos_prueba.retos WHERE vence_ms<=$1",[t]);
  const n=(await db.query("SELECT count(*)::int AS total,count(*) FILTER (WHERE propietario=$1)::int AS cuenta FROM zx_fichaje_retos_prueba.retos",[r.a.cuenta.propietario])).rows[0];
  if(n.total>=64||n.cuenta>=4)throw fallo();
  const q=await db.query("INSERT INTO zx_fichaje_retos_prueba.retos(reto_id,propietario,sesion_id,vence_ms,contenido) VALUES($1,$2,$3,$4,$5::jsonb)",[r.retoId,r.a.cuenta.propietario,r.a.sesion,r.vence,JSON.stringify(r)]);
  if(q.rowCount!==1)throw fallo();
 });}
 async function consumir(id,a,t){return ejecutar(async db=>{
  // DELETE RETURNING garantiza un solo consumidor, incluso en procesos distintos.
  const q=await db.query("DELETE FROM zx_fichaje_retos_prueba.retos WHERE reto_id=$1 AND propietario=$2 AND sesion_id=$3 AND vence_ms>$4 RETURNING contenido",[id,a.cuenta.propietario,a.sesion,t]);
  if(q.rowCount>1)throw fallo();
  return q.rows[0]?.contenido??null;
 });}
 return Object.freeze({guardar,consumir});
}
