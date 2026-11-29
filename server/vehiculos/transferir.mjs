// Zentryx PRO - Servicio de transferencia V1001, candidato no desplegado.
// Solo servidor; exige autenticar con crearIdentidadVehiculos y la función SQL privada.
// La función SQL no está instalada: se conserva el prototipo en tests/informes.
// Alcance inicial: entrega por el responsable actual. La gestión por un tercero,
// auditoría y avisos se deben validar antes de conectar esta ruta al módulo actual.
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const uuid=x=>typeof x==="string"&&UUID.test(x);
const texto=(x,max)=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const identidad=i=>i?.verificado===true&&uuid(i.propietario)&&uuid(i.usuario_id)&&texto(i.empresa_id,200)&&i.empresa_id.trim()===i.empresa_id;
const error=(codigo,mensaje)=>Object.assign(new Error(mensaje),{codigo});
const denegar=()=>error("ZX_ACCESO_DENEGADO","Transferencia no autorizada");
const conflicto=()=>error("ZX_CONFLICTO_REMOTO","El vehículo o la operación han cambiado. Conserva la solicitud original.");
const datosInvalidos=()=>error("ZX_DATOS_INVALIDOS","Datos de transferencia no válidos.");
const sinConfirmar=()=>error("ZX_SIN_CONFIRMAR","No se confirmó la transferencia. Reintenta con el mismo identificador.");
const campos=new Set(["operacion_id","vehiculo_id","uso_anterior_id","usuario_nuevo_id","km","motivo","lat","lng","dispositivo"]);
function solicitud(p){
 if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!campos.has(k)))throw datosInvalidos();
 if(!["operacion_id","vehiculo_id","uso_anterior_id","usuario_nuevo_id"].every(k=>Object.hasOwn(p,k)&&uuid(p[k]))||
 !Number.isInteger(p.km)||p.km<0||p.km>2147483647||!texto(p.motivo,1000))throw datosInvalidos();
 const lat=p.lat??null,lng=p.lng??null,dispositivo=p.dispositivo??null;
 if((lat===null)!==(lng===null)||lat!==null&&(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)||
 dispositivo!==null&&(typeof dispositivo!=="string"||dispositivo.length>1000))throw datosInvalidos();
 return Object.freeze({operacion_id:p.operacion_id.toLowerCase(),vehiculo_id:p.vehiculo_id.toLowerCase(),uso_anterior_id:p.uso_anterior_id.toLowerCase(),
 usuario_nuevo_id:p.usuario_nuevo_id.toLowerCase(),km:p.km,motivo:p.motivo.trim(),lat,lng,dispositivo});
}
const Q_VEHICULO="select id::text as id from public.vehiculos where id=$1::uuid and empresa_id=$2 for update";
const Q_RECIBO="select id::text as id,vehiculo_id,empresa_id,uso_anterior_id::text as uso_anterior_id,usuario_anterior_id,usuario_nuevo_id,nombre_nuevo,usuario_nuevo,km_transferencia::text as km,lat,lng,motivo,dispositivo,estado,uso_nuevo_id::text as uso_nuevo_id from public.transferencias_vehiculos where id=$1::uuid and empresa_id=$2";
const Q_RECEPTOR="select id::text as id,empresa_id,nombre,usuario,activo,estado,rol from public.usuarios where id=$1::uuid and empresa_id=$2 for share";
const Q_TRANSFERIR="select zx_vehiculos_privado.transferir($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::text,$9::numeric,$10::text,$11::double precision,$12::double precision,$13::text)::text as uso_nuevo_id";
function coincide(t,s,i){
 return t.id===s.operacion_id&&t.empresa_id===i.empresa_id&&t.vehiculo_id===s.vehiculo_id&&t.uso_anterior_id===s.uso_anterior_id&&
 t.usuario_anterior_id===i.usuario_id&&t.usuario_nuevo_id===s.usuario_nuevo_id&&t.km!==null&&t.km!==""&&Number(t.km)===s.km&&
 t.motivo===s.motivo&&t.lat===s.lat&&t.lng===s.lng&&t.dispositivo===s.dispositivo&&t.estado==="confirmada"&&uuid(t.uso_nuevo_id);
}
export function crearServicioTransferencia({pool,autenticar}={}){
 if(typeof pool?.connect!=="function"||typeof autenticar!=="function")throw Error("Servicio de transferencia sin configurar");
 return async function transferir(credencial,p){
  let i;
  try{i=await autenticar(credencial);}catch(_){throw denegar();}
  if(!identidad(i))throw denegar();
  const original=Object.freeze({propietario:i.propietario,usuario_id:i.usuario_id,empresa_id:i.empresa_id});
  const s=solicitud(p);
  if(s.usuario_nuevo_id===original.usuario_id.toLowerCase())throw datosInvalidos();
  let c,abierta=false,descartar=false;
  try{
   c=await pool.connect();
   await c.query("BEGIN");abierta=true;
   // Bloqueo compartido con la función SQL. No aceptar un vehículo de otra empresa.
   const v=await c.query(Q_VEHICULO,[s.vehiculo_id,original.empresa_id]);
   if(v.rows?.length!==1||v.rows[0].id!==s.vehiculo_id)throw denegar();
   const recibo=await c.query(Q_RECIBO,[s.operacion_id,original.empresa_id]);
   if(!Array.isArray(recibo.rows)||recibo.rows.length>1)throw conflicto();
   let nuevoUsoId;
   if(recibo.rows.length===1){
    const t=recibo.rows[0];
    // Un recibo confirmado es histórico: no releer el nombre actual ni reescribir.
    if(!coincide(t,s,original))throw conflicto();
    nuevoUsoId=t.uso_nuevo_id;
   }else{
    const r=await c.query(Q_RECEPTOR,[s.usuario_nuevo_id,original.empresa_id]);
    const u=r.rows?.[0];
    if(r.rows?.length!==1||u.id!==s.usuario_nuevo_id||u.empresa_id!==original.empresa_id||u.activo!==true||
       String(u.estado||"").trim().toLowerCase()!=="activo"||!texto(u.rol,100)||["invitado"].includes(u.rol.trim().toLowerCase()))throw denegar();
    const nombre=texto(u.nombre,200)?u.nombre.trim():texto(u.usuario,200)?u.usuario.trim():null;
    const usuario=texto(u.usuario,200)?u.usuario.trim():null;
    if(!nombre)throw denegar();
    const aplicado=await c.query(Q_TRANSFERIR,[s.operacion_id,s.vehiculo_id,s.uso_anterior_id,original.empresa_id,original.usuario_id,
       u.id,nombre,usuario,s.km,s.motivo,s.lat,s.lng,s.dispositivo]);
    nuevoUsoId=aplicado.rows?.[0]?.uso_nuevo_id;
    if(aplicado.rows?.length!==1||!uuid(nuevoUsoId))throw sinConfirmar();
    // Verificar el recibo antes de confirmar el guardado.
    const comprobacion=await c.query(Q_RECIBO,[s.operacion_id,original.empresa_id]);
    if(comprobacion.rows?.length!==1||!coincide(comprobacion.rows[0],s,original)||comprobacion.rows[0].uso_nuevo_id!==nuevoUsoId)throw sinConfirmar();
   }
   const actual=await autenticar(credencial);
   if(!identidad(actual)||["propietario","usuario_id","empresa_id"].some(k=>actual[k]!==original[k]))throw denegar();
   await c.query("COMMIT");abierta=false;
   return Object.freeze({ok:true,operacion_id:s.operacion_id,uso_nuevo_id:nuevoUsoId});
  }catch(e){
   if(abierta){try{await c.query("ROLLBACK");abierta=false;}catch(_){descartar=true;}}
   if(e?.codigo&&["ZX_ACCESO_DENEGADO","ZX_CONFLICTO_REMOTO","ZX_DATOS_INVALIDOS","ZX_SIN_CONFIRMAR"].includes(e.codigo))throw e;
   if(e?.code==="42501")throw denegar();
   if(["40001","23505","40P01"].includes(e?.code))throw conflicto();
   throw sinConfirmar();
  }finally{if(c)await c.release(descartar);}
 };
}
