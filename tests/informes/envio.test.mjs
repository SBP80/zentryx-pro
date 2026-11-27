import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {crearServicioEnvio,crearArchivoPostgres} from "../../server/informes/envio.mjs";

const A={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"a",empresa_id:"empresa-a"};
const B={verificado:true,propietario:"00000000-0000-4000-8000-000000000002",usuario_id:"b",empresa_id:"empresa-a"};
const C={...A,empresa_id:"otra"};
const pdf=Buffer.from("%PDF-1.4\nDocumento ficticio\n%%EOF\n");
const otro=Buffer.from("%PDF-1.4\nDocumento corregido\n%%EOF\n");
const normal={tipo:"normales",desde:"2026-11-23",hasta:"2026-11-27",pdf};
const extra={tipo:"extras",desde:"2026-11-20",hasta:"2026-11-26",pdf};
const huella=p=>createHash("sha256").update(p).digest("hex");
const propio=(a,b)=>a.propietario===b.propietario&&a.usuario_id===b.usuario_id&&a.empresa_id===b.empresa_id;
const periodo=(a,b)=>a.empresa_id===b.empresa_id&&a.usuario_id===b.usuario_id&&a.tipo===b.tipo&&a.desde===b.desde&&a.hasta===b.hasta;
const copia=r=>r?{...r,pdf:Buffer.from(r.pdf)}:null;
const cred={a:A,b:B,c:C};
function entorno(){
  const filas=[],llamadas=[],estado={valido:true,correo:"demo@example.invalid",whatsapp:"+34000000000",respuesta:{aceptado:true,comprobante:"prueba-1"},falloArchivo:false,falloRed:false};
  const archivo={
    async preparar(r){
      let anterior=filas.find(x=>periodo(x,r)&&x.estado!=="preparado")||filas.find(x=>periodo(x,r)&&x.sha256===r.sha256);
      if(!anterior){anterior={...r,id:"10000000-0000-4000-8000-"+String(filas.length+1).padStart(12,"0"),estado:"preparado",enviado_en:null,comprobante:null};filas.push(copia(anterior));}
      return copia(anterior);
    },
    async obtener(p,id){return copia(filas.find(r=>r.id===id&&propio(r,p)));},
    async reservar(p,id,sha){
      const r=filas.find(x=>x.id===id&&propio(x,p)&&x.sha256===sha);
      if(!r||r.estado!=="preparado"||filas.some(x=>periodo(x,r)&&x.estado!=="preparado"))return false;
      r.estado="enviando";return true;
    },
    async finalizar(p,id,e,c){
      const r=filas.find(x=>x.id===id&&propio(x,p));
      if(!r||!["enviando","incierto"].includes(r.estado))return null;
      if(estado.falloArchivo&&e==="enviado")throw Error("Prueba de caída");
      r.estado=e;r.comprobante=c;r.enviado_en=e==="enviado"?"2026-11-27T18:00:00Z":null;return copia(r);
    }
  };
  const proveedor=tipo=>({async enviar(r){
    llamadas.push({tipo,...r,pdf:Buffer.from(r.pdf)});
    if(estado.falloRed)throw Error("Prueba de pérdida de conexión");
    return estado.respuesta;
  }});
  const servicio=crearServicioEnvio({
    autenticar:async c=>cred[c]||null,
    resolverDestino:async(p,t)=>t==="normales"?estado.correo:estado.whatsapp,
    validarDocumento:async()=>estado.valido,
    archivo,proveedores:{correo:proveedor("correo"),whatsapp:proveedor("whatsapp")}
  });
  return {servicio,archivo,filas,llamadas,estado};
}
const falla=(prom,codigo)=>assert.rejects(prom,e=>e.codigo===codigo);

test("01 preparar conserva bytes y no envía",async()=>{
  const e=entorno(),r=await e.servicio.preparar("a",normal);
  assert.equal(r.estado,"preparado");assert.equal(r.sha256,huella(pdf));
  assert.deepEqual(e.filas[0].pdf,pdf);assert.equal(e.llamadas.length,0);
  assert.equal("pdf" in r,false);
});
test("02 identidad sin verificar rechazada",async()=>{
  const e=entorno();await falla(e.servicio.preparar("inventada",normal),"SESION");assert.equal(e.filas.length,0);
});
test("03 periodo incorrecto o PDF inválido rechazados",async()=>{
  const e=entorno();await falla(e.servicio.preparar("a",{...normal,hasta:"2026-11-28"}),"PERIODO");
  await falla(e.servicio.preparar("a",{...normal,pdf:Buffer.from("No es PDF")}),"PDF");
  await falla(e.servicio.preparar("a",{...normal,pdf:Buffer.alloc(5*1024*1024+1)}),"PDF");
});
test("04 destino procede del servidor y no del cliente",async()=>{
  const e=entorno(),r=await e.servicio.preparar("a",{...normal,destinatario:"falso@example.invalid",usuario_id:"b"});
  assert.equal(r.destinatario,e.estado.correo);assert.equal(e.filas[0].usuario_id,"a");
});
test("05 confirmación verifica el archivo y conserva comprobante",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal),r=await e.servicio.confirmar("a",p);
  assert.equal(r.estado,"enviado");assert.equal(r.comprobante,"prueba-1");assert.ok(r.enviado_en);
  assert.deepEqual(e.llamadas[0].pdf,pdf);assert.equal(e.llamadas[0].idempotencia,p.id);
});
test("06 WhatsApp separado del correo",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",extra);await e.servicio.confirmar("a",p);
  assert.equal(e.llamadas[0].tipo,"whatsapp");assert.equal(e.llamadas[0].destinatario,e.estado.whatsapp);
});
test("07 doble pulsación y repetición no duplican",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);
  await Promise.all([e.servicio.confirmar("a",p),e.servicio.confirmar("a",p)]);
  assert.equal((await e.servicio.confirmar("a",p)).estado,"enviado");assert.equal(e.llamadas.length,1);
});
test("08 documento distinto del mismo periodo no provoca un segundo envío",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal),q=await e.servicio.preparar("a",{...normal,pdf:otro});
  assert.notEqual(p.id,q.id);
  await Promise.allSettled([e.servicio.confirmar("a",p),e.servicio.confirmar("a",q)]);
  assert.equal(e.llamadas.length,1);
});
test("09 otra identidad u otra empresa no puede confirmar",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);
  await falla(e.servicio.confirmar("b",p),"DOCUMENTO");await falla(e.servicio.confirmar("c",p),"DOCUMENTO");
  assert.equal(e.llamadas.length,0);
});
test("10 PDF o huella alterados no se envían",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);
  await falla(e.servicio.confirmar("a",{...p,sha256:huella(otro)}),"DOCUMENTO");
  e.filas[0].pdf=otro;await falla(e.servicio.confirmar("a",p),"PDF");assert.equal(e.llamadas.length,0);
});
test("11 cambio de datos antes de enviar obliga a revisar",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.valido=false;
  await falla(e.servicio.confirmar("a",p),"DOCUMENTO");assert.equal(e.llamadas.length,0);
});
test("12 cambio de destinatario obliga a revisar",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.correo="otro@example.invalid";
  await falla(e.servicio.confirmar("a",p),"DESTINO");assert.equal(e.llamadas.length,0);
});
test("13 caída de red queda incierta sin reenvío",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.falloRed=true;
  assert.equal((await e.servicio.confirmar("a",p)).estado,"incierto");
  assert.equal((await e.servicio.confirmar("a",p)).estado,"incierto");assert.equal(e.llamadas.length,1);
});
test("14 aceptación sin comprobante no figura enviada",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.respuesta={aceptado:true};
  assert.equal((await e.servicio.confirmar("a",p)).estado,"incierto");
});
test("15 rechazo definitivo queda fallido sin reintento",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.respuesta={aceptado:false,rechazoDefinitivo:true};
  assert.equal((await e.servicio.confirmar("a",p)).estado,"fallido");
  await e.servicio.confirmar("a",p);assert.equal(e.llamadas.length,1);
});
test("16 aceptación con fallo al archivar no vuelve a enviar",async()=>{
  const e=entorno(),p=await e.servicio.preparar("a",normal);e.estado.falloArchivo=true;
  assert.equal((await e.servicio.confirmar("a",p)).estado,"incierto");
  await e.servicio.confirmar("a",p);assert.equal(e.llamadas.length,1);
});
test("17 adaptador PostgreSQL usa transacción, bloqueo y parámetros",async()=>{
  const llamadas=[],r={...A,...normal,id:"10000000-0000-4000-8000-000000000001",destinatario:"demo@example.invalid",sha256:huella(pdf),estado:"preparado"};
  const cliente={async query(sql,p=[]){
    llamadas.push({sql,p});
    if(sql.startsWith("select id,propietario")&&sql.includes("where propietario"))return {rows:[r]};
    if(sql.startsWith("update "))return {rows:[r],rowCount:1};
    if(sql.startsWith("insert "))return {rows:[r],rowCount:1};
    return {rows:[],rowCount:0};
  },release(){llamadas.push({sql:"RELEASE"});}};
  const a=crearArchivoPostgres({query:cliente.query,connect:async()=>cliente});
  await a.preparar(r);assert.equal(llamadas[0].sql,"BEGIN");
  assert.ok(llamadas.some(x=>x.sql.includes("pg_advisory_xact_lock")));
  assert.ok(llamadas.some(x=>x.sql.startsWith("insert ")&&x.p[7]===pdf));
  assert.equal(await a.reservar(A,r.id,r.sha256),true);
  assert.ok(llamadas.some(x=>x.sql.startsWith("update ")&&x.sql.includes("estado='preparado'")&&x.p[4]===r.sha256));
  assert.equal(llamadas.at(-1).sql,"RELEASE");
});
