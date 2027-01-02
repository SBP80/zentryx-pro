// Copia previa al arranque. Solo lectura, generada en el dispositivo del titular.
window.ZXCopia = (() => {
  const huella='6c8465f77d626a071956a727d60d3fa9ca06efaa0ea2989474bf33abfb0a6626';
  const carpetas=['usuarios','zentryx-usuarios','zentryx-usuarios-docs','zentryx-usuarios-documentos','zentryx-trabajos','zentryx-clientes'];
  const enc=new TextEncoder();
  const hex=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
  const tabla=Uint32Array.from({length:256},(_,c)=>{
    for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0);
    return c;
  });
  function crc32(datos){
    let c=0xffffffff;
    for(let i=0;i<datos.length;i++) c=(c>>>8)^tabla[(c^datos[i])&255];
    return (c^0xffffffff)>>>0;
  }
  // ZIP sin compresión. Los datos se incorporan como Blob para limitar la memoria.
  function archivo(){
    const partes=[],indice=[];
    let pos=0;
    function agregar(nombre,blob,crc){
      const ruta=enc.encode(nombre), n=ruta.length;
      const a=new DataView(new ArrayBuffer(30)),b=new DataView(new ArrayBuffer(46));
      a.setUint32(0,0x04034b50,true);
      a.setUint16(4,20,true); a.setUint16(6,2048,true);
      a.setUint16(12,((2027-1980)<<9)|34,true);
      a.setUint32(14,crc,true);
      a.setUint32(18,blob.size,true); a.setUint32(22,blob.size,true);
      a.setUint16(26,n,true);
      b.setUint32(0,0x02014b50,true); b.setUint16(4,20,true);
      new Uint8Array(b.buffer).set(new Uint8Array(a.buffer,4,26),6);
      b.setUint32(42,pos,true);
      partes.push(a,ruta,blob); indice.push(b,ruta);
      pos+=30+n+blob.size;
    }
    function terminar(nombre='Zentryx_Archivos_20270102.zip'){
      const fin=new DataView(new ArrayBuffer(22)),central=new Blob(indice);
      fin.setUint32(0,0x06054b50,true);
      fin.setUint16(8,indice.length/2,true); fin.setUint16(10,indice.length/2,true);
      fin.setUint32(12,central.size,true); fin.setUint32(16,pos,true);
      return new File([...partes,central,fin],nombre,{type:'application/zip'});
    }
    return {agregar,terminar};
  }
  async function inventario(sb){
    const filas=[];
    async function recorrer(bucket,prefijo='',nivel=0){
      if(nivel>5) throw Error('inventario');
      const {data,error}=await sb.storage.from(bucket).list(prefijo,{limit:100,sortBy:{column:'name',order:'asc'}});
      if(error||!data||data.length>=100) throw Error('listado');
      for(const o of data){
        if(!/^[a-zA-Z0-9_. -]+$/.test(o.name)||['.','..'].includes(o.name)) throw Error('ruta');
        const ruta=prefijo?prefijo+'/'+o.name:o.name;
        if(!o.id) await recorrer(bucket,ruta,nivel+1);
        else filas.push({bucket,ruta,id:o.id,bytes:Number(o.metadata?.size),etag:o.metadata?.eTag});
      }
    }
    for(const c of carpetas) await recorrer(c);
    const lineas=filas.map(o=>o.bucket+'/'+o.ruta+'|'+o.id+'|'+o.bytes).sort();
    if(filas.length!==67 || await hex(enc.encode(lineas.join('\n')))!==huella) throw Error('inventario');
    return filas;
  }
  function agrupar(filas){
    const grupos=[];
    let suma=0;
    for(const o of filas){
      if(!grupos.length||suma+o.bytes>31900000){grupos.push([]);suma=0;}
      grupos[grupos.length-1].push(o);suma+=o.bytes;
    }
    return grupos;
  }
  async function preparar(sb,id,progreso,plan){
    const {data:t,error}=await sb.rpc('zx_titular_actual',{});
    if(error||!t?.propietario||t.usuario_id!==String(id)||t.empresa_id!=='demo') throw Error('sesion');
    const filas=await inventario(sb),zip=archivo(),detalle=[];
    if(plan){
      if(plan.inicial && plan.inicial!==JSON.stringify(filas)) throw Error('inventario');
      plan.inicial=JSON.stringify(filas);
    }
    const grupos=plan?.pequenos?agrupar(filas):[filas];
    if(plan) plan.total=grupos.length;
    const lote=grupos[plan?.indice||0];
    for(const o of lote){
      progreso('Descargando '+(detalle.length+1)+' de '+lote.length);
      const {data,error}=await sb.storage.from(o.bucket).download(o.ruta);
      if(error||!data||data.size!==o.bytes) throw Error('descarga');
      const bytes=new Uint8Array(await data.arrayBuffer()),nombre=o.bucket+'/'+o.ruta;
      zip.agregar(nombre,data,crc32(bytes));
      detalle.push({nombre,bytes:data.size,sha256:await hex(bytes)});
    }
    progreso('Comprobando los 67 archivos…');
    if(JSON.stringify(filas)!==JSON.stringify(await inventario(sb))) throw Error('inventario');
    const resumen=enc.encode(JSON.stringify(detalle,null,2));
    zip.agregar('inventario.json',new Blob([resumen]),crc32(resumen));
    if(plan) plan.cantidad=lote.length;
    return zip.terminar(grupos.length>1?'Zentryx_20270102_'+(plan.indice+1)+'_de_'+grupos.length+'.zip':undefined);
  }
  async function firma(blob){
    const hashes=[];
    for(let i=0;i<blob.size;i+=4194304) hashes.push(await hex(await blob.slice(i,i+4194304).arrayBuffer()));
    return hex(enc.encode(hashes.join('')));
  }
  async function iniciar(btn,id){
    if(btn.disabled||window.ZENTRYX_BACKEND_CONFIG?.url!=='https://idtaamivqbiuxtjywuux.supabase.co') return;
    btn.disabled=true;
    const estado=document.getElementById('zx_res_estado');
    const progreso=s=>{if(!btn.isConnected)throw Error('cerrado');estado.textContent=s;};
    const modo=document.getElementById('zx_res_partes');
    const plan={pequenos:modo.checked,indice:0,verificados:0};
    modo.disabled=true;
    const zona=document.createElement('div');
    zona.style.cssText='display:grid;gap:8px';
    btn.after(zona);
    let enlace=null,zip=null,sello='';
    function limpiar(){
      if(enlace) URL.revokeObjectURL(enlace);
      enlace=null;zip=null;zona.replaceChildren();
    }
    const observador=new MutationObserver(()=>{
      if(!btn.isConnected){observador.disconnect();limpiar();}
    });
    observador.observe(document.body,{subtree:true,childList:true});
    function control(tag,nombre){
      const el=document.createElement(tag);
      if(tag==='button') el.type='button';
      el.className=btn.className;
      el.style.cssText='display:block;text-align:center;background:#155dcc;color:white;text-decoration:none;padding:14px;border-radius:12px';
      el.textContent=nombre;zona.append(el);return el;
    }
    async function siguiente(){
      btn.disabled=true;
      try {
        progreso('Revisando el acceso de propietario…');
        zip=await preparar(window.sb,id,progreso,plan);
        sello=await firma(zip);
        const parte=plan.total>1?' '+(plan.indice+1)+' de '+plan.total:'';
        progreso('ZIP'+parte+' listo. Contiene datos privados sin cifrar. Guárdalo en Archivos y vuelve a verificarlo.');
        enlace=URL.createObjectURL(zip);
        const a=control('a','Descargar ZIP'+parte+' · '+Math.ceil(zip.size/1e6)+' MB');
        a.href=enlace;a.download=zip.name;
        a.onclick=()=>{estado.textContent='Si aparece el aviso, pulsa Descargar. Busca el ZIP en Archivos → Descargas. Si no aparece, prueba la otra opción.';};
        if(typeof navigator.share==='function'){
          const compartir=control('button','Compartir → Guardar en Archivos');
          compartir.onclick=async()=>{
            try{
              await navigator.share({files:[zip]});
              estado.textContent='Si lo guardaste, pulsa Verificar copia guardada.';
            }catch(e){
              estado.textContent=e.name==='AbortError'?'Se canceló el envío. Pulsa Descargar ZIP.':'No se pudo compartir el ZIP. Pulsa Descargar ZIP o usa ZIP pequeños.';
            }
          };
        }
        const comprobar=control('button','Verificar copia guardada');
        const input=document.createElement('input');
        input.type='file';input.accept='.zip,application/zip';input.hidden=true;
        zona.append(input);
        comprobar.onclick=()=>{input.value='';input.click();};
        input.onchange=async()=>{
          const f=input.files[0];if(!f||comprobar.disabled)return;
          comprobar.disabled=true;
          try{
            progreso('Leyendo la copia guardada…');
            if(f.size!==zip.size||await firma(f)!==sello) throw Error();
            plan.verificados+=plan.cantidad;plan.indice++;
            limpiar();
            if(plan.indice===plan.total){
              progreso('Copia verificada · '+plan.verificados+' de 67 archivos');
              observador.disconnect();btn.remove();modo.parentElement.remove();zona.remove();
            }else{
              progreso('Verificados '+plan.verificados+' de 67. Conserva todos los ZIP y prepara el siguiente.');
              btn.textContent='Preparar ZIP '+(plan.indice+1)+' de '+plan.total;
              btn.disabled=false;btn.hidden=false;btn.onclick=siguiente;
            }
          }catch{estado.textContent='No coincide. Selecciona '+(zip?.name||'el ZIP recién guardado')+'.';comprobar.disabled=false;}
        };
        btn.hidden=true;
      }catch(e){
        limpiar();
        estado.textContent=e.message==='inventario'?'El inventario ha cambiado. Revisa la copia antes de continuar.':'Copia incompleta. Revisa tu sesión y la conexión y vuelve a intentarlo.';
        btn.disabled=false;btn.hidden=false;btn.onclick=siguiente;
      }
    }
    await siguiente();
  }
  return {iniciar};
})();
