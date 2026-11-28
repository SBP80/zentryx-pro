// Adaptador HTTP solo en CI; no publica servicios fuera de loopback.
import {createServer} from "node:http";
import {Readable} from "node:stream";
export async function conHttpLocal(atender,prueba){
 const servidor=createServer(async(req,res)=>{
  try{
   const origen="http://127.0.0.1:"+servidor.address().port;
   const solicitud=new Request(origen+req.url,{method:req.method,headers:req.headers,...(["GET","HEAD"].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:"half"})});
   const r=await atender(solicitud);
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch(_){res.writeHead(500,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end('{"ok":false,"codigo":"ZX_SERVICIO_NO_DISPONIBLE"}');}
 });
 await new Promise((ok,no)=>{servidor.once("error",no);servidor.listen(0,"127.0.0.1",ok);});
 const origen="http://127.0.0.1:"+servidor.address().port;
 try{return await prueba((ruta,opciones)=>fetch(origen+ruta,opciones));}
 finally{servidor.closeAllConnections();await new Promise(ok=>servidor.close(ok));}
}
