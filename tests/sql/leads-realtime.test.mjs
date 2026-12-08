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
// 0022: leads, their history and the Meta conversations are published for Supabase Realtime.
const published = async () =>
  (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' order by 1")).rows.map((r) => r.tablename).join();
// Supabase creates the publication; it may already hold other tables.
await db.exec("create publication supabase_realtime; create table public.other(id int primary key); alter publication supabase_realtime add table public.other;");
await db.exec(readFileSync(M + "0022_leads_realtime.sql", "utf8"));
ok("three tables added, others kept", (await published()) === "lead_activities,leads,meta_conversations,other");
await db.exec(readFileSync(M + "0022_leads_realtime.sql", "utf8"));
ok("running it again changes nothing", (await published()) === "lead_activities,leads,meta_conversations,other");

// Without the publication (local Postgres), it creates it.
const db2 = new PGlite();
await db2.exec("create role authenticated nologin; create table public.leads(id int primary key); create table public.lead_activities(id int primary key); create table public.meta_conversations(id int primary key);");
await db2.exec(readFileSync(M + "0022_leads_realtime.sql", "utf8"));
ok("creates the publication when missing", (await db2.query("select count(*)::int n from pg_publication_tables where pubname='supabase_realtime'")).rows[0].n === 3);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
