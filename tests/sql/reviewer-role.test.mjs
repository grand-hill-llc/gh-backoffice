import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const M=fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
const db=new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema storage; create schema vault; create schema net; create schema cron; create schema extensions;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
grant usage on schema auth, storage, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create function storage.extension(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name),'.',1)) $$;
grant execute on all functions in schema storage to authenticated;
alter table storage.objects enable row level security; grant select,insert,update,delete on storage.objects to authenticated;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ select 1::bigint $$;
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ select 1::bigint $$;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
const U={a:"00000000-0000-0000-0000-00000000000a",b:"00000000-0000-0000-0000-00000000000b",x:"00000000-0000-0000-0000-000000000001"};
await db.exec(`insert into auth.users values ('${U.a}','adriangerig@gmail.com'),('${U.b}','b@t.co'),('${U.x}','x@t.co');`);
for (const f of ["0001_foundations.sql","0002_projects.sql","0003_leads.sql","0004_convert_lead.sql","0005_subcontractor_portal.sql","0006_email_alerts.sql"]) await db.exec(readFileSync(M+f,"utf8").replace(/create extension[^;]+;/g,""));
await db.exec(`
insert into subcontractors(id,company_name) values ('10000000-0000-0000-0000-000000000001','X Co');
insert into profiles(id,email,role) values ('${U.a}','AdrianGerig@gmail.com','super_admin'),('${U.b}','b@t.co','admin') on conflict (id) do update set email=excluded.email, role=excluded.role, subcontractor_id=null;
insert into profiles(id,email,role,subcontractor_id) values ('${U.x}','x@t.co','subcontractor','10000000-0000-0000-0000-000000000001') on conflict (id) do update set email=excluded.email, role=excluded.role, subcontractor_id=excluded.subcontractor_id;`);
await db.exec(readFileSync(M+"0007_settings.sql","utf8"));
// 0015 only adds a column to app_settings.
await db.exec(readFileSync(M+"0015_staff_language.sql","utf8"));
await db.exec(readFileSync(M+"0018_meta_messages.sql","utf8"));
let pass=0,fail=0; const ok=(l,c)=>{if(c)pass++;else{fail++;console.log("FAIL",l)}};
async function as(uid,sql){ await db.exec(`set test.uid='${uid}'; set role authenticated;`); try{return {rows:(await db.query(sql)).rows}}catch(e){return {error:e.message}} finally{await db.exec("reset role;")} }
async function svc(sql){ await db.exec(`set test.uid=''; set role service_role;`); try{return {rows:(await db.query(sql)).rows}}catch(e){return {error:e.message}} finally{await db.exec("reset role;")} }
await db.exec("grant usage on schema public to service_role;");
const A=U.a,B=U.b,X=U.x;
await db.exec(readFileSync(M + "0023_reviewer_role.sql", "utf8"));
const R = "00000000-0000-0000-0000-0000000000ee";
await db.exec(`insert into auth.users values ('${R}','info+metareview@t.co'); insert into profiles(id,email,full_name,role) values ('${R}','info+metareview@t.co','Meta Review','reviewer');`);

// Data the reviewer must not see.
await db.exec(`
insert into clients(id,name) values ('20000000-0000-0000-0000-000000000001','Cliente real');
insert into bids(id,title,client_id) values ('30000000-0000-0000-0000-000000000001','Bid real','20000000-0000-0000-0000-000000000001');
insert into leads(id,name,source,status,owner_id) values ('40000000-0000-0000-0000-000000000001','Ana','facebook','new','${A}');
insert into lead_activities(lead_id,kind,summary,created_by) values ('40000000-0000-0000-0000-000000000001','message','Hola',null);
insert into meta_conversations(channel,sender_id,lead_id) values ('facebook','PSID1','40000000-0000-0000-0000-000000000001');`);

const n = async (sql) => { const r = await as(R, sql); return r.error ? `error: ${r.error}` : r.rows.length; };
ok("reviewer sees leads", (await n("select id from leads")) === 1);
ok("reviewer sees the history", (await n("select id from lead_activities")) === 1);
ok("reviewer sees the conversation", (await n("select id from meta_conversations")) === 1);
ok("reviewer sees team names", (await n("select id from profiles where role in ('super_admin','admin')")) === 2);
ok("reviewer doesn't see subcontractor logins", (await n("select id from profiles where role = 'subcontractor'")) === 0);
ok("reviewer sees no clients", (await n("select id from clients")) === 0);
ok("reviewer sees no bids", (await n("select id from bids")) === 0);
ok("reviewer sees no subcontractors", (await n("select id from subcontractors")) === 0);
ok("reviewer reads no settings", (await n("select * from app_settings")) === 0 || String(await n("select * from app_settings")).startsWith("error"));

ok("reviewer moves the stage", (await n("update leads set status='contacted' where id='40000000-0000-0000-0000-000000000001' returning id")) === 1);
ok("reviewer records a note", (await n(`insert into lead_activities(lead_id,kind,summary) values ('40000000-0000-0000-0000-000000000001','note','Llamar') returning id`)) === 1);
ok("note signed by the reviewer", (await db.query(`select created_by from lead_activities where summary='Llamar'`)).rows[0].created_by === R);
ok("reviewer can't sign as someone else", String(await n(`insert into lead_activities(lead_id,kind,summary,created_by) values ('40000000-0000-0000-0000-000000000001','note','x','${A}')`)).startsWith("error"));
ok("reviewer can't create leads", String(await n(`insert into leads(name,source,status) values ('Nuevo','website','new')`)).startsWith("error"));
ok("reviewer can't delete leads", (await n("delete from leads returning id")) === 0);
ok("reviewer can't delete history", (await n("delete from lead_activities returning id")) === 0);
ok("reviewer can't edit clients", (await n("update clients set name='x' returning id")) === 0);
ok("reviewer can't change roles", (await n(`update profiles set role='super_admin' where id='${R}' returning id`)) === 0);
ok("reviewer is not staff", (await as(R, "select public.is_staff() s")).rows[0].s === false);
ok("staff is not reviewer", (await as(A, "select public.is_reviewer() r")).rows[0].r === false);
ok("staff still sees everything", (await as(B, "select id from clients")).rows.length === 1);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
