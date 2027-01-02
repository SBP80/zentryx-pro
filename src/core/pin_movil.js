// Acceso habitual. Solo se conserva en disco la renovación cifrada y el identificador aleatorio.
(()=>{
"use strict";
const root="https://idtaamivqbiuxtjywuux.supabase.co", store="zx-vinculo-v1", live="zx-llave-activa-v1";
const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const base=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const keyOf=s=>crypto.subtle.importKey("raw",bytes(s),"AES-GCM",false,["encrypt","decrypt"]);
function read(){
 try{const item=JSON.parse(localStorage.getItem(store));// El servidor valida también los registros previos a V3688.
 return item&&/^[a-f0-9]{64}$/.test(item.device)&&item.cipher&&item.iv?item:null;}catch{return null;}
}
function forget(){
 localStorage.removeItem(store);sessionStorage.removeItem(live);
}
async function request(data,token){
 const headers={"Content-Type":"application/json"};
 if(token)headers.Authorization="Bearer "+token;
 const r=await fetch(root+"/functions/v1/zx-pin-dispositivo",{method:"POST",headers,body:JSON.stringify(data),credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw Object.assign(Error(),{status:r.status});
 const j=await r.json();if(data.action==="unlink"&&j.ok===true)return j;if(!j.ok||!j.key||(j.until!==null&&!(Date.parse(j.until)>Date.now())))throw Error();
 return j;
}
async function save(session,device,key,until,first){
 if(!session?.refresh_token||!session.user?.id)throw Error();
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},await keyOf(key),new TextEncoder().encode(session.refresh_token));
 if(!first&&(read()?.device!==device||!sessionStorage.getItem(live)))return;
 sessionStorage.setItem(live,JSON.stringify({device,key,user:session.user.id}));
 localStorage.setItem(store,JSON.stringify({device,until,iv:base(iv),cipher:base(cipher)}));
}
async function link(session,unlink=false){
 const device=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
 if(unlink){await request({action:"unlink",device},session.access_token);forget();return;}
 const r=await request({action:"link",device},session.access_token);
 await save(session,device,r.key,r.until,true);
}
async function open(c,usuario,pin){
 const d=read();
 if(!d||c.supabaseUrl!==root)throw Object.assign(Error(),{status:403});
 const r=await request({action:"open",device:d.device,usuario,pin});
 const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(d.iv)},await keyOf(r.key),bytes(d.cipher));
 if(read()?.device!==d.device)throw Error();
 const res=await c.auth.refreshSession({refresh_token:new TextDecoder().decode(raw)});
 if(res.error||!res.data?.session)throw Object.assign(Error(),{status:res.error?.status===400?403:503});
 await save(res.data.session,d.device,r.key,r.until,true);
 return res;
}
function suspend(){
 const d=read(),a=JSON.parse(sessionStorage.getItem(live)||"null");
 if(!d||!a||d.device!==a.device)return false;
 sessionStorage.removeItem(live);return true;
}
window.ZX_PIN_MOVIL=Object.freeze({read,forget,link,open,suspend});
window.sb?.auth?.onAuthStateChange?.((event,s)=>{
 if(event==="SIGNED_OUT"){sessionStorage.removeItem(live);return;}
 if(event!=="TOKEN_REFRESHED")return;
 try{
  const a=JSON.parse(sessionStorage.getItem(live)),d=read();
  if(d&&a?.device===d.device&&a.user===s?.user?.id)save(s,d.device,a.key,d.until,false).catch(()=>{});
 }catch{}
});
})();