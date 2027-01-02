// Las referencias históricas se conservan en la base. Las firmas sólo viven en la vista.
window.ZXArchivos = (() => {
  const origen = 'https://idtaamivqbiuxtjywuux.supabase.co';
  const base = origen + '/storage/v1/object/public/';
  const buckets = new Set(['usuarios','zentryx-usuarios','zentryx-usuarios-docs',
    'zentryx-usuarios-documentos','zentryx-clientes','zentryx-trabajos']);
  const privado = url => typeof url === 'string' && url.startsWith(base);
  function objeto(url) {
    if (!privado(url) || window.ZENTRYX_BACKEND_CONFIG?.url !== origen) throw Error('Proyecto incorrecto');
    const [bucket,...partes] = url.slice(base.length).split(/[?#]/)[0].split('/').map(decodeURIComponent);
    if (!buckets.has(bucket) || !partes.length || partes.some(p => !p || p==='.' || p==='..' || /[\\/\x00-\x1f]/.test(p))) throw Error('Ruta incorrecta');
    return [window.sb.storage.from(bucket), partes.join('/')];
  }
  async function firmar(url, descarga=false) {
    const [cliente,ruta] = objeto(url);
    const {data,error} = await cliente.createSignedUrl(ruta,120,{download:descarga});
    if (error || !data?.signedUrl?.startsWith(origen+'/storage/v1/object/sign/')) throw Error('Sin acceso');
    return data.signedUrl;
  }
  const aviso = () => alert('No se pudo abrir el archivo privado. Comprueba la conexión y el acceso de propietario.');
  async function abrir(url,descarga=false) {
    if (!privado(url)) {
      if (/^(https?:|blob:)/i.test(url)) window.open(url,'_blank','noopener');
      return;
    }
    const w=window.open('about:blank','_blank');
    if (!w) return alert('Permite abrir ventanas para ver el archivo.');
    w.opener=null;
    try {const destino=await firmar(url,descarga); if(!w.closed) w.location.replace(destino);}
    catch {w.close(); aviso();}
  }
  async function compartir(url,nombre) {
    try {
      const [cliente,ruta]=objeto(url);
      const {data,error}=await cliente.download(ruta);
      if(error || !data) throw Error();
      const f=new File([data],nombre || ruta.split('/').pop(),{type:data.type});
      if(navigator.canShare?.({files:[f]})) {
        try {await navigator.share({files:[f],title:f.name});return;}
        catch(e){if(e.name==='AbortError') return; if(e.name!=='NotAllowedError') throw e;}
      }
      const a=document.createElement('a');
      a.href=URL.createObjectURL(f); a.download=f.name;
      document.body.append(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    } catch {aviso();}
  }
  function atributo(url,esc) {
    return privado(url) ? 'data-zx-privado="'+esc(url)+'"' : 'src="'+esc(url)+'"';
  }
  async function foto(el,url) {
    const actual=()=>el.isConnected && el.dataset.zxPrivado===url;
    function reintentar() {
      if(!actual()) return;
      const boton=document.createElement('button');
      boton.type='button';
      boton.className=el.className;
      boton.style.cssText='font-size:12px;color:#114586;border:1px solid #aac6e8;padding:2px;overflow-wrap:anywhere';
      boton.textContent='Reintentar foto';
      boton.onclick=e=>{
        e.stopPropagation();
        const nueva=el.cloneNode(false);
        nueva.removeAttribute('src');
        boton.replaceWith(nueva);
      };
      el.replaceWith(boton);
    }
    try {
      const [cliente,ruta]=objeto(url);
      const {data,error}=await cliente.download(ruta);
      if(!actual()) return;
      if(error || !data?.size) return reintentar();
      const local=URL.createObjectURL(data);
      el.onload=()=>URL.revokeObjectURL(local);
      el.onerror=()=>{ URL.revokeObjectURL(local); reintentar(); };
      el.src=local;
    } catch {reintentar();}
  }
  async function cargar(el) {
    const url=el.dataset.zxPrivado;
    if(!privado(url)) return;
    if(el.matches(".zx_user_avatar,.zx_user_row_avatar")) return foto(el,url);
    try {
      const src=await firmar(url);
      if(el.isConnected && el.dataset.zxPrivado===url) el.src=src;
    } catch {el.title='Archivo privado no disponible';}
  }
  const selector='img[data-zx-privado],iframe[data-zx-privado]';
  new MutationObserver(cambios=>{
    const nuevos=new Set();
    for(const c of cambios) for(const n of c.addedNodes) {
      if(n.nodeType!==1 || !n.isConnected) continue;
      if(n.matches(selector)) nuevos.add(n);
      n.querySelectorAll(selector).forEach(el=>nuevos.add(el));
    }
    nuevos.forEach(cargar);
  }).observe(document.documentElement,{childList:true,subtree:true});
  async function imprimir(html) {
    const doc=new DOMParser().parseFromString(html,'text/html');
    await Promise.all([...doc.querySelectorAll(selector)].map(async el=>{
      el.src=await firmar(el.dataset.zxPrivado);
      el.removeAttribute('data-zx-privado');
    }));
    return '<!doctype html>'+doc.documentElement.outerHTML;
  }
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');
    if(a && privado(a.href)) {e.preventDefault(); abrir(a.href,a.hasAttribute('download'));}
  },true);
  return {privado,atributo,abrir,compartir,imprimir,aviso};
})();
