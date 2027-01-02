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
    function terminar(){
      const fin=new DataView(new ArrayBuffer(22)),central=new Blob(indice);
      fin.setUint32(0,0x06054b50,true);
      fin.setUint16(8,indice.length/2,true); fin.setUint16(10,indice.length/2,true);
      fin.setUint32(12,central.size,true); fin.setUint32(16,pos,true);
      return new File([...partes,central,fin],'Zentryx_Archivos_20270102.zip',{type:'application/zip'});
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
  async function preparar(sb,id,progreso){
    const {data:t,error}=await sb.rpc('zx_titular_actual',{});
    if(error||!t?.propietario||t.usuario_id!==String(id)||t.empresa_id!=='demo') throw Error('sesion');
    const filas=await inventario(sb),zip=archivo(),detalle=[];
    for(const o of filas){
      progreso('Descargando '+(detalle.length+1)+' de 67');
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
    return zip.terminar();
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
    try {
      progreso('Revisando el acceso de propietario…');
      let zip=await preparar(window.sb,id,progreso);
      const sello=await firma(zip);
      progreso('Copia privada de 129 MB sin cifrar. Guárdala en Archivos y vuelve aquí para comprobarla.');
      btn.textContent='Guardar copia';btn.disabled=false;
      const comprobar=document.createElement('button');
      comprobar.type='button';comprobar.className=btn.className;comprobar.textContent='Verificar copia guardada';
      const input=document.createElement('input');input.type='file';input.accept='.zip,application/zip';input.hidden=true;
      btn.after(comprobar,input);
      comprobar.onclick=()=>{input.value='';input.click();};
      input.onchange=async()=>{
        const f=input.files[0]; if(!f)return;
        comprobar.disabled=true;
        try{
          progreso('Leyendo la copia guardada…');
          if(f.size!==zip.size||await firma(f)!==sello) throw Error();
          progreso('Copia verificada · 67 de 67 archivos');
          zip=null;input.remove();comprobar.remove();btn.remove();
        }catch{estado.textContent='No coincide. Selecciona el ZIP recién guardado.';comprobar.disabled=false;}
      };
      btn.onclick=async()=>{
        try {
          if(navigator.canShare?.({files:[zip]})) await navigator.share({files:[zip]});
          else {
            const a=document.createElement('a');a.href=URL.createObjectURL(zip);a.download=zip.name;
            document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),120000);
          }
        }catch(e){if(e.name!=='AbortError') estado.textContent='No se pudo guardar. Comprueba el espacio disponible.';}
      };
    }catch(e){
      estado.textContent=e.message==='inventario'?'El inventario ha cambiado. Revisa la copia antes de continuar.':'Copia incompleta. Revisa tu sesión y la conexión y vuelve a intentarlo.';
      btn.disabled=false;
    }
  }
  return {iniciar};
})();
