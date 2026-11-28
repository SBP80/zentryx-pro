// Zentryx PRO - Almacén de avisos V2. Compatible con SQL_AVISOS_DOBLE_V2.
// No utiliza ni cambia las tablas de notificaciones existentes.
import {intentoAviso} from "./avisos.mjs";
const iso=/^\d{4}-\d{2}-\d{2}$/;
const tipos=["entrada","inicio_comida","fin_comida","salida","normales","extras"];
const id=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const estados=["aceptado","fallido","incierto"];
function fecha(v){if(typeof v!=="string"||!iso.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
function parametros(a){
 if(!a||!id(a.empresa_id)||!id(a.usuario_id)||!fecha(a.fecha)||!tipos.includes(a.tipo))throw Error("Aviso no válido.");
 const n=intentoAviso(a);if(n===null)throw Error("Clave de aviso no coincide.");
 return [a.empresa_id,a.usuario_id,a.fecha,a.tipo,n];
}
function desdeClave(clave){
 if(typeof clave!=="string"||clave.length>1000)throw Error("Clave de aviso no válida.");
 const p=JSON.parse(clave);
 if(!Array.isArray(p)||!(p.length===4||(p.length===5&&p[4]===2)))throw Error("Clave de aviso no válida.");
 return parametros({empresa_id:p[0],usuario_id:p[1],fecha:p[2],tipo:p[3],intento:p[4],clave});
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function validarHorarios(v){
 const hora=x=>typeof x==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x);
 if(!v||!["avisar_comida","avisar_normales","avisar_extras"].every(k=>typeof v[k]==="boolean")||
   !["inicio_comida","fin_comida","informe_normales","informe_extras"].every(k=>hora(v[k]))||
   (v.avisar_comida&&v.inicio_comida>=v.fin_comida)||!Number.isInteger(v.margen_min)||v.margen_min<0||v.margen_min>60)throw Error("Horarios de aviso no válidos.");
 return [v.avisar_comida,v.inicio_comida,v.fin_comida,v.avisar_normales,v.informe_normales,v.avisar_extras,v.informe_extras,v.margen_min];
}
// autorizarAdministrador debe verificar la cuenta y su permiso de empresa en el servidor.
// No se acepta el rol del cliente, ni se concede permiso por una sesión local.
export function crearAlmacenAvisos(pool,{autorizarAdministrador}={}){
 if(typeof pool?.query!=="function")throw Error("Almacén de avisos sin configurar.");
 return Object.freeze({
  async preferencias(empresa){
   if(!id(empresa))throw Error("Empresa no válida.");
   const r=await pool.query("select habilitado,avisar_comida,to_char(inicio_comida,'HH24:MI') as inicio_comida,to_char(fin_comida,'HH24:MI') as fin_comida,avisar_normales,to_char(informe_normales,'HH24:MI') as informe_normales,avisar_extras,to_char(informe_extras,'HH24:MI') as informe_extras,margen_min,revision::text as revision from zx_avisos_privado.preferencias where empresa_id=$1",[empresa]);
   return r.rows?.[0]??null;
  },
  async guardarHorarios(credencial,empresa,v,revision){
   if(typeof autorizarAdministrador!=="function")throw Error("Administración de avisos sin configurar.");
   const p=await autorizarAdministrador(credencial);
   if(!p||p.verificado!==true||p.empresa_id!==empresa||!id(empresa)||typeof p.propietario!=="string"||!uuid.test(p.propietario))throw Error("No autorizado.");
   if(typeof revision!=="string"||!/^(0|[1-9]\d{0,17})$/.test(revision))throw Error("Revisión no válida.");
   const valores=[empresa,...validarHorarios(v),p.propietario];
   // Guardar preferencias no activa los avisos; una activación posterior será explícita.
   const r=revision==="0"
    ?await pool.query("insert into zx_avisos_privado.preferencias(empresa_id,avisar_comida,inicio_comida,fin_comida,avisar_normales,informe_normales,avisar_extras,informe_extras,margen_min,actualizado_por) values($1,$2,$3::time,$4::time,$5,$6::time,$7,$8::time,$9,$10::uuid) on conflict(empresa_id) do nothing returning revision::text as revision,habilitado",valores)
    :await pool.query("update zx_avisos_privado.preferencias set avisar_comida=$2,inicio_comida=$3::time,fin_comida=$4::time,avisar_normales=$5,informe_normales=$6::time,avisar_extras=$7,informe_extras=$8::time,margen_min=$9,actualizado_por=$10::uuid where empresa_id=$1 and revision=$11::bigint returning revision::text as revision,habilitado",[...valores,revision]);
   if(!r.rows?.[0])throw Error("Los horarios han cambiado. Vuelve a cargarlos.");
   return r.rows[0];
  },
  async reservar(aviso){
   const p=parametros(aviso);
   const r=await pool.query("select zx_avisos_privado.reservar($1,$2,$3::date,$4,$5::integer) as reservado",p);
   return r.rows?.[0]?.reservado===true;
  },
  async registrar(clave,estado){
   if(!estados.includes(estado))throw Error("Estado de aviso no válido.");
   const r=await pool.query("select zx_avisos_privado.registrar($1,$2,$3::date,$4,$5::integer,$6) as registrado",[...desdeClave(clave),estado]);
   if(r.rows?.[0]?.registrado!==true)throw Error("No se pudo registrar el resultado del aviso.");
  }
 });
}
