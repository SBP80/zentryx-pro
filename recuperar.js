(async()=>{
'use strict'
const el=id=>document.getElementById(id),nota=el('nota'),inicio=el('solicitud'),cambio=el('cambio')
const enlace=new URL(location.href),codigo=enlace.searchParams.get('code')
const retorno=!!enlace.hash||enlace.searchParams.has('error')||enlace.searchParams.has('code')
history.replaceState(null,'',enlace.pathname)
const mostrar=t=>{nota.textContent=t}
try{
 const config=window.ZENTRYX_BACKEND_CONFIG
 if(!isSecureContext||location.origin!=='https://sbp80.github.io'||config?.url!=='https://idtaamivqbiuxtjywuux.supabase.co')throw Error()
 const memoria=new Map()
 const temporal=k=>k.endsWith('-code-verifier')
 const storage={
  setItem(k,v){if(temporal(k))localStorage.setItem(k,v);else memoria.set(k,v)},
  getItem(k){return temporal(k)?localStorage.getItem(k):memoria.get(k)??null},
  removeItem(k){if(temporal(k))localStorage.removeItem(k);else memoria.delete(k)}
 }
 const c=window.supabase.createClient(config.url,config.publishableKey,{auth:{flowType:'pkce',storage,storageKey:'zx-propietario-recuperacion',detectSessionInUrl:false,autoRefreshToken:false,persistSession:true}})
 const salir=async()=>{try{await c.auth.signOut({scope:'local'})}catch{}memoria.clear()}
 window.addEventListener('pagehide',()=>{memoria.clear();cambio.reset();cambio.hidden=true})
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
 inicio.onsubmit=async ev=>{
  ev.preventDefault()
  const b=inicio.querySelector('button')
  if(b.disabled||inicio.hidden)return
  b.disabled=true;mostrar('Solicitando enlace…')
  try{
   const r=await c.auth.resetPasswordForEmail(el('correo').value.trim(),{redirectTo:enlace.origin+enlace.pathname})
   if(r.error){mostrar(r.error.status===429?'Espera unos minutos antes de volver a solicitarlo.':'No se pudo solicitar el enlace. Comprueba el correo y la conexión.');return}
   inicio.reset();inicio.hidden=true
   mostrar('Solicitud recibida. Si el correo está registrado, recibirás un enlace. Abre el más reciente en este mismo navegador. Revisa también el correo no deseado.')
  }catch{mostrar('No se pudo confirmar la solicitud. Comprueba la conexión.')}finally{b.disabled=false}
 }
 if(!retorno){inicio.hidden=false;mostrar('Introduce el correo de tu cuenta de Producción.');return}
 const fallar=async()=>{cambio.reset();cambio.hidden=true;inicio.hidden=false;mostrar('No se pudo validar el enlace. Solicita uno nuevo y ábrelo en este navegador.');await salir()}
 if(!codigo)return await fallar()
 const r=await c.auth.exchangeCodeForSession(codigo)
 const id=r.data?.user?.id
 if(r.error||!id||r.data.user.is_anonymous!==false||r.data.session?.user?.id!==id)return await fallar()
 const titular=async()=>{
  const {data,error}=await c.rpc('zx_titular_actual',{})
  return !error&&data?.propietario===true&&data.sujeto===id&&data.empresa_id==='demo'
 }
 if(!await titular())return await fallar()
 mostrar('Elige al menos 12 caracteres. Este cambio solo afecta a tu contraseña de Producción.')
 cambio.hidden=false
 cambio.onsubmit=async ev=>{
  ev.preventDefault()
  const b=cambio.querySelector('button')
  if(b.disabled||cambio.hidden)return
  const p=el('clave').value
  if(p!==el('copia').value){mostrar('Las contraseñas no coinciden.');return}
  if(p.length<12||new TextEncoder().encode(p).length>72){mostrar('Usa al menos 12 caracteres y un máximo de 72 bytes.');return}
  cambio.reset();b.disabled=true;mostrar('Guardando…')
  try{
   if(!await titular())return await fallar()
   const u=await c.auth.updateUser({password:p})
   if(u.error||u.data?.user?.id!==id){mostrar('No se pudo guardar. Elige otra contraseña o solicita otro enlace.');return}
   cambio.hidden=true;mostrar('Contraseña actualizada. Vuelve al acceso de propietario e inicia sesión.')
   await salir()
  }catch{mostrar('No se pudo confirmar el cambio. Comprueba la conexión.')}finally{b.disabled=false}
 }
}catch{mostrar('No se pudo iniciar la recuperación. Abre la página con conexión en Safari.')}
})()
