// Prueba de Auth real con Supabase local y Mailpit. Nunca usar un proyecto alojado.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {setTimeout as esperar} from "node:timers/promises";
const env=Object.fromEntries(readFileSync(process.argv[2],"utf8").split(/\r?\n/).flatMap(l=>{
 const m=l.match(/^([A-Z_]+)=(?:"([^"]*)"|([^"]*))$/);return m?[[m[1],m[2]??m[3]]]:[];
}));
const api="http://127.0.0.1:54321/auth/v1",mail="http://127.0.0.1:54324/api/v1";
if(env.API_URL!=="http://127.0.0.1:54321"||!env.ANON_KEY||!env.SERVICE_ROLE_KEY)throw Error("Solo se admite el entorno local desechable.");
const worker="00000000-0000-4000-8000-000000000001",empresa="empresa-prueba";
const correo="piloto@example.com",ajeno="ajeno@example.com";
async function request(path,{key=env.ANON_KEY,token=key,method="GET",body}={}){
 const r=await fetch(api+path,{method,headers:{apikey:key,Authorization:"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(15000)});
 return {ok:r.ok,status:r.status,data:await r.json().catch(()=>({}))};
}
async function crear(correo,id){
 const r=await request("/admin/users",{key:env.SERVICE_ROLE_KEY,method:"POST",body:{email:correo,email_confirm:true,app_metadata:{zentryx_usuario_id:id,zentryx_empresa_id:empresa,zentryx_informes_habilitado:true}}});
 if(!r.ok||!r.data.id)throw Error("No se pudo crear el usuario local de prueba: "+r.status);
 return r.data.id;
}
async function codigo(correo){
 for(let i=0;i<30;i++){
  const r=await fetch(mail+"/messages",{signal:AbortSignal.timeout(5000)}),j=await r.json();
  const msg=j.messages?.find(m=>m.To?.some(t=>t.Address===correo));
  if(msg){
   const detalle=await (await fetch(mail+"/message/"+encodeURIComponent(msg.ID),{signal:AbortSignal.timeout(5000)})).json();
   const token=(String(detalle.Text||"")+" "+String(detalle.HTML||"")).match(/ZX-CODIGO:\s*(\d{6,10})/);
   if(token)return token[1];
  }
  await esperar(1000);
 }
 throw Error("No se ha recibido un código válido en Mailpit local.");
}
const propietario=await crear(correo,worker);
await crear(ajeno,"00000000-0000-4000-8000-000000000002");
console.log("OK 01: dos cuentas Auth ficticias creadas con metadatos de administrador.");
const window={};
runInNewContext(readFileSync(new URL("../../src/core/informes_identidad.js",import.meta.url),"utf8"),{window,URL});
let local={id:worker,empresa_id:empresa,created_at:1};
const factory=window.ZX_crearSesionSeguraInformes;
// Adaptador de prueba al REST real. No prueba el SDK ni la red de producción.
const auth=factory({url:"https://zx-local.example.invalid",clavePublica:"local",leerSesion:()=>local,validarSesion:()=>!!local,crearCliente(){
 let session=null;
 return {auth:{
  async signInWithOtp({email,options}){const r=await request("/otp",{method:"POST",body:{email,create_user:options.shouldCreateUser}});return {error:r.ok?null:{status:r.status}};},
  async verifyOtp({email,token,type}){const r=await request("/verify",{method:"POST",body:{email,token,type}});session=r.ok?r.data:null;return {data:{session},error:r.ok?null:{status:r.status}};},
  async getSession(){return {data:{session},error:null};},
  async signOut(){const s=session;session=null;if(s?.access_token)await request("/logout",{method:"POST",token:s.access_token});return {error:null};}
 }};
}});
await auth.solicitarCodigo(correo);
const otp=await codigo(correo);
console.log("OK 02: Auth envía un código real al buzón local, sin correo externo.");
await auth.verificarCodigo(correo,otp);
const session=(await auth.getSession()).data.session;
assert.ok(session?.access_token&&session.user.id===propietario,"La sesión no coincide con el propietario");
const comprobado=await request("/user",{token:session.access_token});
assert.ok(comprobado.ok&&comprobado.data.id===propietario&&comprobado.data.app_metadata.zentryx_usuario_id===worker&&comprobado.data.app_metadata.zentryx_empresa_id===empresa,"Auth no confirma la cuenta vinculada");
console.log("OK 03: código aceptado y cuenta vinculada comprobada mediante Auth real.");
const repetido=await request("/verify",{method:"POST",body:{email:correo,token:otp,type:"email"}});
assert.ok(!repetido.ok,"El código no debe volver a funcionar");
console.log("OK 04: código de un solo uso.");
await auth.cerrar();
assert.equal((await auth.getSession()).data.session,null);
console.log("OK 05: cierre de sesión de informes.");
await auth.solicitarCodigo(ajeno);
const otpAjeno=await codigo(ajeno);
await assert.rejects(auth.verificarCodigo(ajeno,otpAjeno),/cuenta autorizada/);
assert.equal((await auth.getSession()).data.session,null);
console.log("OK 06: código válido de otro trabajador no da acceso.");
const noExiste=await request("/otp",{method:"POST",body:{email:"no-registrado@example.com",create_user:false}});
const lista=await request("/admin/users",{key:env.SERVICE_ROLE_KEY});
assert.ok(lista.ok&&lista.data.users.length===2&&!lista.data.users.some(u=>u.email==="no-registrado@example.com"),"Se ha creado una cuenta no autorizada");
console.log("OK 07: pedir un código no crea trabajadores nuevos.");
