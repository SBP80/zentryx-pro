import test from "node:test";
import assert from "node:assert/strict";
import {createECDH,createHash} from "node:crypto";
import {crearAutorizacionesAvisos,crearRuntimeAvisos} from "../../server/informes/runtime_avisos.mjs";

const now=Date.parse("2026-11-27T07:05:00Z");
const p={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000002",empresa_id:"empresa-a"};
const otro={...p,propietario:"00000000-0000-4000-8000-000000000003"};
const ec=createECDH("prime256v1");ec.generateKeys();
const pub=ec.getPublicKey().toString("base64url"),priv=ec.getPrivateKey().toString("base64url");
const cliente=createECDH("prime256v1");cliente.generateKeys();
const sub={endpoint:"https://web.push.apple.com/prueba-ficticia",keys:{p256dh:cliente.getPublicKey().toString("base64url"),auth:Buffer.alloc(16,7).toString("base64url")}};
const piloto={...p,huella:createHash("sha256").update(sub.endpoint).digest("hex")};
const antiguo={...sub,endpoint:"https://web.push.apple.com/prueba-antigua"};
const a={usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha:"2026-11-27",tipo:"entrada",clave:JSON.stringify([p.empresa_id,p.usuario_id,"2026-11-27","entrada"])};
const pref={habilitado:true,avisar_comida:true,inicio_comida:"14:00",fin_comida:"15:00",avisar_normales:true,informe_normales:"17:05",avisar_extras:true,informe_extras:"17:05",margen_min:0};
function entorno(){
 const st={ahora:now,cuentas:[p],permitido:true,vigente:true,habitual:true,lista:[sub],reservas:new Map(),preferencias:{...pref},eventos:[],lecturas:0,antesLeer:null,envios:[],llamadas:[],status:201,bajas:0};
 const claveDB=params=>JSON.stringify(params[4]===2?params.slice(0,5):params.slice(0,4));
 const filas=rows=>({rows,rowCount:rows.length});
 const pool={async query(sql,params){
  st.llamadas.push({sql,params});
  if(sql.includes("from auth.users"))return filas(st.cuentas);
  if(sql.includes("as permitido"))return filas([{permitido:st.permitido&&st.preferencias.habilitado&&(params.length!==4||st.habitual&&st.vigente&&params[3]===piloto.huella)}]);
  if(sql.includes("as reservado")&&sql.includes("select exists"))return filas([{reservado:st.reservas.get(claveDB(params))==="reservado"}]);
  if(sql.includes("as vigente"))return filas([{vigente:st.vigente}]);
  if(sql.includes("zx_avisos_privado.reservar(")){const k=claveDB(params),r=!st.reservas.has(k);if(r)st.reservas.set(k,"reservado");return filas([{reservado:r}]);}
  if(sql.includes("zx_avisos_privado.registrar(")){const k=claveDB(params);if(st.reservas.get(k)!=="reservado")return filas([{registrado:false}]);st.reservas.set(k,params[5]);return filas([{registrado:true}]);}
  if(sql.includes("select habilitado,avisar_comida"))return filas([st.preferencias]);
  if(sql.startsWith("select endpoint,p256dh,auth_secret"))return filas(st.vigente?st.lista.map(s=>({endpoint:s.endpoint,p256dh:s.keys.p256dh,auth_secret:s.keys.auth})):[]);
  if(sql.startsWith("update zx_avisos_privado.suscripciones")){st.bajas++;st.vigente=false;return filas([{ok:1}]);}
  throw Error("Consulta inesperada");
 },async connect(){return {async query(sql,params){
  st.llamadas.push({sql,params});
  if(sql.startsWith("begin")||sql==="commit"||sql==="rollback")return filas([]);
  if(sql.includes("from public.usuarios"))return filas([{id:p.usuario_id,empresa_id:p.empresa_id,activo:true,estado:"activo"}]);
  if(sql.includes("from public.config_empresa"))return filas([{laboral:{viernes:480,pais:"España",comunidad:"Madrid",provincia:"Madrid",localidad:"Municipio A"}}]);
  if(sql.includes("from public.horarios_usuario"))return filas([{viernes:480,hora_entrada:"08:00:00",hora_salida:"17:00:00"}]);
  if(sql.includes("from public.fichajes")){st.lecturas++;if(st.antesLeer)st.antesLeer(st.lecturas);return filas(st.eventos);}
  if(sql.includes("to_regclass("))return filas([{disponible:true}]);
  if(sql.includes("from public.jornadas")&&sql.includes("count(*)"))return filas([{total:5,abiertas:0}]);
  if(sql.includes("from public.festivos")||sql.includes("from public.solicitudes_laborales")||sql.includes("from public.jornadas")||sql.includes("from public.informes_semanales_archivo"))return filas([]);
  throw Error("Consulta laboral inesperada");
 },release(){}};}};
 const opciones={pool,webpush:{generateRequestDetails(s,payload){return {endpoint:s.endpoint,method:"POST",headers:{"Content-Encoding":"aes128gcm",Authorization:"vapid prueba"},body:Buffer.from(payload)};}},clavePublica:pub,clavePrivada:priv,contacto:"mailto:prueba@example.invalid",habilitado:true,piloto,reloj:()=>st.ahora,fetcher:async(url,init)=>{st.envios.push({url,init});return {status:st.status};}};
 return {st,pool,opciones,auth:crearAutorizacionesAvisos(pool)};
}
test("01 selecciona solamente cuentas habilitadas con suscripción activa",async()=>{
 const e=entorno();assert.deepEqual(await e.auth.listarTrabajadores({limite:10}),[p]);
 const q=e.st.llamadas[0];assert.deepEqual(q.params,[10]);assert.match(q.sql,/raw_app_meta_data/);assert.match(q.sql,/is_anonymous=false/);assert.match(q.sql,/banned_until/);assert.match(q.sql,/vence_en>clock_timestamp/);assert.match(q.sql,/u.activo=true/);
});
test("02 permiso retirado y empresa desactivada bloquean",async()=>{
 const e=entorno();assert.deepEqual(await e.auth.autorizarTrabajador(p),p);
 e.st.permitido=false;assert.equal(await e.auth.autorizarTrabajador(p),null);
 e.st.permitido=true;e.st.preferencias.habilitado=false;assert.equal(await e.auth.autorizarTrabajador(p),null);
});
test("03 cuenta duplicada o ajena bloqueada",async()=>{
 const e=entorno();e.st.cuentas=[p,otro];assert.equal(await e.auth.autorizarTrabajador(p),null);
 e.st.cuentas=[otro];assert.equal(await e.auth.autorizarTrabajador(p),null);
});
test("04 exige una reserva previa del aviso",async()=>{
 const e=entorno();assert.equal(await e.auth.autorizarAviso(a),null);
 e.st.reservas.set(a.clave,"reservado");assert.deepEqual(await e.auth.autorizarAviso(a),p);
 e.st.reservas.set(a.clave,"aceptado");assert.equal(await e.auth.autorizarAviso(a),null);
});
test("05 comprueba endpoint, propietario y claves actuales",async()=>{
 const e=entorno();e.st.reservas.set(a.clave,"reservado");assert.equal(await e.auth.autorizarDispositivo(p,a,sub),true);
 assert.deepEqual(e.st.llamadas.at(-1).params,[sub.endpoint,p.propietario,p.usuario_id,p.empresa_id,sub.keys.p256dh,sub.keys.auth]);
 e.st.vigente=false;assert.equal(await e.auth.autorizarDispositivo(p,a,sub),false);
 assert.equal(await e.auth.autorizarDispositivo(p,a,{...sub,endpoint:"https://127.0.0.1/prueba"}),false);
});
test("06 ciclo completo reúne componentes existentes",async()=>{
 const e=entorno(),r=await crearRuntimeAvisos(e.opciones).ejecutar();
 assert.equal(r.aceptados,1);assert.equal(r.errores,0);assert.equal(e.st.envios.length,1);assert.equal(e.st.reservas.get(JSON.stringify([...JSON.parse(a.clave),2])),"aceptado");assert.ok(e.st.lecturas>=4);
 assert.equal(JSON.parse(e.st.envios[0].init.body.toString()).tipo,"entrada");
});
test("07 no repite aviso en otra instancia",async()=>{
 const e=entorno();await crearRuntimeAvisos(e.opciones).ejecutar();await crearRuntimeAvisos(e.opciones).ejecutar();assert.equal(e.st.envios.length,1);
});
test("08 modo desactivado no consulta ni envía",async()=>{
 const e=entorno(),r=await crearRuntimeAvisos({...e.opciones,habilitado:false}).ejecutar();assert.equal(r.estado,"desactivado");assert.equal(e.st.llamadas.length,0);
});
test("09 fichaje durante última lectura impide enviar",async()=>{
 const e=entorno();e.st.antesLeer=n=>{if(n>=4)e.st.eventos=[{tipo:"entrada",created_at:"2026-11-27T07:04:00Z"}];};
 const r=await crearRuntimeAvisos(e.opciones).ejecutar();assert.equal(r.fallidos,1);assert.equal(e.st.envios.length,0);
});
test("10 suscripción retirada durante última lectura no recibe aviso",async()=>{
 const e=entorno();e.st.antesLeer=n=>{if(n>=4)e.st.vigente=false;};
 const r=await crearRuntimeAvisos(e.opciones).ejecutar();assert.equal(r.fallidos,1);assert.equal(e.st.envios.length,0);
});
test("11 respuesta 410 revoca suscripción y no se repite",async()=>{
 const e=entorno();e.st.status=410;const r=await crearRuntimeAvisos(e.opciones).ejecutar();assert.equal(r.fallidos,1);assert.equal(e.st.bajas,1);assert.equal(e.st.envios.length,1);
 await crearRuntimeAvisos(e.opciones).ejecutar();assert.equal(e.st.envios.length,1);
});

test("12 reserva y resultado del primer aviso no autorizan el segundo",async()=>{
 const e=entorno(),b={...a,intento:2,clave:JSON.stringify([...JSON.parse(a.clave),2])};
 e.st.reservas.set(a.clave,"reservado");assert.equal(await e.auth.autorizarAviso(b),null);
 e.st.reservas.set(b.clave,"reservado");assert.deepEqual(await e.auth.autorizarAviso(b),p);
 assert.equal(await e.auth.autorizarAviso({...b,intento:3}),null);
 assert.equal(await e.auth.autorizarAviso({...b,clave:a.clave}),null);
});
test("13 ciclo completo guarda y emite ambos avisos con ids distintos",async()=>{
 const e=entorno(),r=crearRuntimeAvisos(e.opciones);e.st.ahora=Date.parse("2026-11-27T07:00:00Z");
 assert.equal((await r.ejecutar()).aceptados,1);e.st.ahora+=300000;
 assert.equal((await r.ejecutar()).aceptados,1);await r.ejecutar();e.st.ahora+=60000;await r.ejecutar();
 assert.equal(e.st.envios.length,2);assert.equal(e.st.reservas.size,2);
 const payloads=e.st.envios.map(x=>JSON.parse(x.init.body.toString()));assert.notEqual(payloads[0].id,payloads[1].id);
 assert.deepEqual([...e.st.reservas.values()],["aceptado","aceptado"]);
});
test("14 fichaje después del primer aviso cancela el segundo en el runtime",async()=>{
 const e=entorno(),r=crearRuntimeAvisos(e.opciones);e.st.ahora=Date.parse("2026-11-27T07:00:00Z");
 await r.ejecutar();e.st.ahora+=300000;e.st.eventos=[{tipo:"entrada",created_at:"2026-11-27T07:03:00Z"}];await r.ejecutar();assert.equal(e.st.envios.length,1);
});

test("15 piloto requiere destino completo y no permite activación general accidental",()=>{
 const e=entorno();assert.throws(()=>crearRuntimeAvisos({...e.opciones,piloto:null}),/obligatorio/);
 assert.throws(()=>crearRuntimeAvisos({...e.opciones,piloto:{...piloto,huella:"falsa"}}),/no válido/);
});
test("16 piloto solo autoriza la cuenta exacta y exige metadatos de servidor",async()=>{
 const e=entorno(),auth=crearAutorizacionesAvisos(e.pool,{piloto});
 const ajeno={...p,usuario_id:"00000000-0000-4000-8000-000000000004"};
 e.st.cuentas=[p,ajeno];assert.deepEqual(await auth.listarTrabajadores({limite:10}),[p]);
 assert.match(e.st.llamadas[0].sql,/zentryx_avisos_piloto/);assert.match(e.st.llamadas[0].sql,/email_confirmed_at/);
 assert.deepEqual(e.st.llamadas[0].params,[10,p.propietario,p.usuario_id,p.empresa_id]);
 assert.equal(await auth.autorizarTrabajador(ajeno),null);
});
test("17 dos registros activos: solo el destino habitual recibe el aviso",async()=>{
 const e=entorno();e.st.lista=[antiguo,sub];const r=await crearRuntimeAvisos(e.opciones).ejecutar();
 assert.equal(r.aceptados,1);assert.deepEqual(e.st.envios.map(s=>s.url),[sub.endpoint]);
});
test("18 destino habitual ausente: no reserva ni usa el antiguo",async()=>{
 const e=entorno();e.st.habitual=false;e.st.lista=[antiguo];const r=await crearRuntimeAvisos(e.opciones).ejecutar();
 assert.equal(r.aceptados,0);assert.equal(e.st.reservas.size,0);assert.equal(e.st.envios.length,0);
});
test("19 autorización final rechaza el dispositivo antiguo aun con reserva",async()=>{
 const e=entorno(),auth=crearAutorizacionesAvisos(e.pool,{piloto});e.st.reservas.set(a.clave,"reservado");
 assert.equal(await auth.autorizarDispositivo(p,a,antiguo),false);
 assert.equal(await auth.autorizarDispositivo(p,a,sub),true);
 e.st.habitual=false;assert.equal(await auth.autorizarDispositivo(p,a,sub),false);
});
