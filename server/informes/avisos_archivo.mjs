// Zentryx PRO - Almacén de avisos V1. Adaptador de servidor para SQL_AVISOS_PROGRAMADOS_V1.
// No utiliza ni cambia las tablas de notificaciones existentes.
const iso=/^\d{4}-\d{2}-\d{2}$/;
const tipos=["entrada","inicio_comida","fin_comida","salida","normales","extras"];
const id=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const estados=["aceptado","fallido","incierto"];
function fecha(v){if(typeof v!=="string"||!iso.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
function parametros(a){
 if(!a||!id(a.empresa_id)||!id(a.usuario_id)||!fecha(a.fecha)||!tipos.includes(a.tipo))throw Error("Aviso no válido.");
 return [a.empresa_id,a.usuario_id,a.fecha,a.tipo];
}
function desdeClave(clave){
 if(typeof clave!=="string"||clave.length>1000)throw Error("Clave de aviso no válida.");
 const p=JSON.parse(clave);
 if(!Array.isArray(p)||p.length!==4)throw Error("Clave de aviso no válida.");
 return parametros({empresa_id:p[0],usuario_id:p[1],fecha:p[2],tipo:p[3]});
}
export function crearAlmacenAvisos(pool){
 if(typeof pool?.query!=="function")throw Error("Almacén de avisos sin configurar.");
 return Object.freeze({
  async preferencias(empresa){
   if(!id(empresa))throw Error("Empresa no válida.");
   const r=await pool.query("select habilitado,avisar_comida,to_char(inicio_comida,'HH24:MI') as inicio_comida,to_char(fin_comida,'HH24:MI') as fin_comida,avisar_normales,to_char(informe_normales,'HH24:MI') as informe_normales,avisar_extras,to_char(informe_extras,'HH24:MI') as informe_extras,margen_min,revision::text as revision from zx_avisos_privado.preferencias where empresa_id=$1",[empresa]);
   return r.rows?.[0]??null;
  },
  async reservar(aviso){
   const p=parametros(aviso);
   if(aviso.clave!==JSON.stringify(p))throw Error("Clave de aviso no coincide.");
   const r=await pool.query("select zx_avisos_privado.reservar($1,$2,$3::date,$4) as reservado",p);
   return r.rows?.[0]?.reservado===true;
  },
  async registrar(clave,estado){
   if(!estados.includes(estado))throw Error("Estado de aviso no válido.");
   const r=await pool.query("select zx_avisos_privado.registrar($1,$2,$3::date,$4,$5) as registrado",[...desdeClave(clave),estado]);
   if(r.rows?.[0]?.registrado!==true)throw Error("No se pudo registrar el resultado del aviso.");
  }
 });
}
