// V1001 - PostgreSQL real, exclusivamente en base local de CI creada para esta prueba.
import assert from "node:assert/strict";
import pg from "pg";
import {crearResolverDocumentosUsuario,ZX_VERSION} from "../../server/documentos/autorizar_usuario.mjs";
const {Client}=pg;
const admin=new Client({host:"127.0.0.1",port:5432,user:"zx_prueba",password:"zx_prueba_local",database:"zx_documentos_fixture"});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002",C="10000000-0000-4000-8000-000000000003",D="10000000-0000-4000-8000-000000000004",ADM="10000000-0000-4000-8000-000000000005",G="10000000-0000-4000-8000-000000000006";
const X="20000000-0000-4000-8000-000000000001",Y="20000000-0000-4000-8000-000000000002",Z="20000000-0000-4000-8000-000000000003",W="20000000-0000-4000-8000-000000000004",V="20000000-0000-4000-8000-000000000005";
const origenStorage="https://ficticio.supabase.co",url=id=>origenStorage+"/storage/v1/object/public/zentryx-usuarios-docs/"+id+"/dni/ficticio.pdf";
const identidad=(usuario_id,empresa_id="e1")=>({verificado:true,propietario:"30000000-0000-4000-8000-000000000001",usuario_id,empresa_id});
await admin.connect();
try{
 const db=await admin.query("select current_database() as nombre");assert.equal(db.rows[0].nombre,"zx_documentos_fixture");assert.equal(ZX_VERSION,"1001");
 await admin.query("BEGIN");
 await admin.query(`
  do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;
   if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;end $$;
  create role zx_documentos_fixture_lector nologin;
  create table public.usuarios(id uuid primary key,empresa_id text,rol text,permisos jsonb,activo boolean,estado text,updated_at timestamp);
  create table public.config_empresa(empresa_id text primary key,modulos jsonb,updated_at timestamptz);
  create table public.usuarios_documentos(id uuid primary key,usuario_id uuid references public.usuarios(id),url text,eliminado boolean,updated_at timestamptz);
  alter table public.usuarios enable row level security;
  alter table public.config_empresa enable row level security;
  alter table public.usuarios_documentos enable row level security;
  revoke all on public.usuarios,public.config_empresa,public.usuarios_documentos from public,anon,authenticated;
  grant usage on schema public to zx_documentos_fixture_lector;
  grant select on public.usuarios,public.config_empresa,public.usuarios_documentos to zx_documentos_fixture_lector;
  create policy lectura_fixture on public.usuarios for select to zx_documentos_fixture_lector using(true);
  create policy lectura_fixture on public.config_empresa for select to zx_documentos_fixture_lector using(true);
  create policy lectura_fixture on public.usuarios_documentos for select to zx_documentos_fixture_lector using(true);
 `);
 await admin.query("insert into public.config_empresa values ('e1','{\"usuarios\":true}',now()),('e2','{\"usuarios\":true}',now())");
 for(const [id,empresa,rol,permiso] of [[A,"e1","Usuario",true],[B,"e1","Usuario",true],[C,"e2","Usuario",true],[D,"","Usuario",true],[ADM,"e1","Administrador",false],[G,"e1","Gerente",true]]){
  await admin.query("insert into public.usuarios values($1,$2,$3,$4,true,'activo',now())",[id,empresa,rol,JSON.stringify({modulos:{usuarios:permiso}})]);
 }
 for(const [id,titular,ruta,eliminado] of [[X,A,url(A),false],[Y,B,url(B),false],[Z,C,url(C),false],[W,D,url(D),false],[V,A,url(B),false]])await admin.query("insert into public.usuarios_documentos values($1,$2,$3,$4,now())",[id,titular,ruta,eliminado]);
 const pool={async query(sql,params){await admin.query("set local role zx_documentos_fixture_lector");try{return await admin.query(sql,params);}finally{await admin.query("reset role");}}};
 const resolver=crearResolverDocumentosUsuario({pool,origenStorage});
 const ver=(i,id,tipo="usuario_documento")=>resolver({identidad:i,id,tipo});
 const propio=await ver(identidad(A),X);assert.equal(propio.autorizado,true);assert.equal(propio.registro.path,A+"/dni/ficticio.pdf");assert.equal(propio.empresa_id,"e1");assert.ok(propio.revision);
 assert.equal(await ver(identidad(A),Y),null);assert.equal(await ver(identidad(G),X),null);assert.equal(await ver(identidad(ADM),Z),null);
 assert.equal((await ver(identidad(ADM),Y)).autorizado,true);assert.equal((await ver(identidad(C,"e2"),Z)).autorizado,true);
 assert.equal(await ver(identidad(ADM),W),null);assert.equal(await ver(identidad(A),V),null);
 assert.equal(await ver(identidad(A),X,"cliente"),null);assert.equal(await ver({...identidad(A),verificado:false},X),null);
 await admin.query("update public.usuarios_documentos set eliminado=true where id=$1",[X]);assert.equal(await ver(identidad(A),X),null);
 await admin.query("update public.usuarios_documentos set eliminado=false,updated_at=clock_timestamp()+interval '1 second' where id=$1",[X]);assert.notEqual((await ver(identidad(A),X)).revision,propio.revision);
 await admin.query("update public.config_empresa set modulos='{\"usuarios\":false}' where empresa_id='e1'");assert.equal(await ver(identidad(A),X),null);assert.equal(await ver(identidad(ADM),Y),null);
 await admin.query("update public.config_empresa set modulos='{\"usuarios\":true}' where empresa_id='e1'");
 await admin.query("update public.usuarios set permisos='{}' where id=$1",[A]);assert.equal(await ver(identidad(A),X),null);
 await admin.query("update public.usuarios set activo=false where id=$1",[ADM]);assert.equal(await ver(identidad(ADM),Y),null);
 // Permiso directo de navegador incluso por columna desactiva todo el resolver.
 await admin.query("grant select(url) on public.usuarios_documentos to anon");assert.equal(await ver(identidad(C,"e2"),Z),null);
 await admin.query("revoke select(url) on public.usuarios_documentos from anon");assert.equal((await ver(identidad(C,"e2"),Z)).autorizado,true);
 console.log("OK: documentos personales PostgreSQL, propietario/administrador, otra empresa, módulo desactivado, documento eliminado, ruta ajena, ficha sin empresa y cierre de tablas.");
}finally{await admin.query("ROLLBACK");await admin.end();}
