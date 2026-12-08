// 0021: business card signups → subscribers + leads (ingest_card_signup), cards and their owners, and access (RLS).
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const M = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
const db = new PGlite();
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
const U = { a: "00000000-0000-0000-0000-00000000000a", b: "00000000-0000-0000-0000-00000000000b", x: "00000000-0000-0000-0000-000000000001" };
await db.exec(`insert into auth.users values ('${U.a}','adriangerig@gmail.com'),('${U.b}','b@t.co'),('${U.x}','x@t.co');`);
for (const f of ["0001_foundations.sql", "0002_projects.sql", "0003_leads.sql", "0004_convert_lead.sql", "0005_subcontractor_portal.sql", "0006_email_alerts.sql"])
  await db.exec(readFileSync(M + f, "utf8").replace(/create extension[^;]+;/g, ""));
await db.exec(`
insert into subcontractors(id,company_name) values ('10000000-0000-0000-0000-000000000001','X Co');
insert into profiles(id,email,role) values ('${U.a}','AdrianGerig@gmail.com','super_admin'),('${U.b}','b@t.co','admin') on conflict (id) do update set email=excluded.email, role=excluded.role, subcontractor_id=null;
insert into profiles(id,email,role,subcontractor_id) values ('${U.x}','x@t.co','subcontractor','10000000-0000-0000-0000-000000000001') on conflict (id) do update set email=excluded.email, role=excluded.role, subcontractor_id=excluded.subcontractor_id;`);
await db.exec(readFileSync(M + "0007_settings.sql", "utf8"));
await db.exec(readFileSync(M + "0015_staff_language.sql", "utf8"));
await db.exec(readFileSync(M + "0021_card_subscribers.sql", "utf8"));
await db.exec("grant usage on schema public to service_role;");

let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.log("FAIL", l); } };
async function as(uid, sql) { await db.exec(`set test.uid='${uid}'; set role authenticated;`); try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec("reset role;"); } }
async function svc(sql) { await db.exec(`set test.uid=''; set role service_role;`); try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec("reset role;"); } }
const q = (s) => (s === null ? "null" : `'${String(s).replace(/'/g, "''")}'`);
const signup = (card, name, email, company = null, page = null) =>
  svc(`select * from ingest_card_signup(${q(card)},${q(name)},${q(email)},${q(company)},${q(page)})`);
const one = async (sql) => (await db.query(sql)).rows[0];
const A = U.a, B = U.b, X = U.x;

// Default website owner is B, so a card without owner is distinguishable from Adrian's card (owner A).
await db.exec(`update app_settings set website_lead_owner='${B}'`);
const inAWeek = (await one("select ((now() at time zone 'America/New_York')::date + 7)::text d")).d;

ok("enum has business_card", (await one("select 'business_card'::lead_source::text v")).v === "business_card");
ok("cards seeded", (await db.query("select slug from business_cards order by slug")).rows.map((r) => r.slug).join() === "adrian,julio");
ok("adrian's card owned by his profile", (await one("select owner_id from business_cards where slug='adrian'")).owner_id === A);
ok("julio's card without profile has no owner", (await one("select owner_id from business_cards where slug='julio'")).owner_id === null);

ok("staff can't call it", !!(await as(A, "select * from ingest_card_signup('adrian','N','n@x.co',null,null)")).error);
ok("anon can't call it", !!(await (async () => { await db.exec("set role anon;"); try { await db.query("select * from ingest_card_signup('adrian','N','n@x.co',null,null)"); return { rows: [] }; } catch (e) { return { error: e.message }; } finally { await db.exec("reset role;"); } })()).error);

const r1 = await signup("adrian", "  Ana Torres ", " ANA@Example.com ", "Torres Realty", "/card/adrian");
ok("first signup creates a lead", r1.rows?.length === 1 && r1.rows[0].created === true);
const lead1 = r1.rows[0].lead_id;
const l1 = await one(`select name, email, company, source::text, status::text, owner_id, next_follow_up::text f from leads where id='${lead1}'`);
ok("lead: business_card, new, owner = card's person", l1.source === "business_card" && l1.status === "new" && l1.owner_id === A);
ok("lead: name, email lowercased, company", l1.name === "Ana Torres" && l1.email === "ana@example.com" && l1.company === "Torres Realty");
ok("lead: follow-up in 7 days", l1.f === inAWeek);
const act1 = (await db.query(`select kind::text, summary, created_by from lead_activities where lead_id='${lead1}'`)).rows;
ok("history note in Spanish", act1.length === 1 && act1[0].kind === "note" && act1[0].summary === "Se suscribió a las novedades desde la tarjeta de Adrian Gerig (empresa: Torres Realty)." && act1[0].created_by === null);
const s1 = await one("select * from subscribers where email='ana@example.com'");
ok("subscriber stored and active", s1 && s1.name === "Ana Torres" && s1.card === "adrian" && s1.page === "/card/adrian" && s1.lead_id === lead1 && s1.unsubscribed_at === null);

const r2 = await signup("julio", "Bo Li", "bo@li.co");
const l2 = await one(`select owner_id, company from leads where id='${r2.rows[0].lead_id}'`);
ok("card without owner → default website owner", r2.rows[0].created === true && l2.owner_id === B && l2.company === null);
ok("note without company", (await one(`select summary from lead_activities where lead_id='${r2.rows[0].lead_id}'`)).summary === "Se suscribió a las novedades desde la tarjeta de Julio Canelo.");

// Unsubscribe, then sign up again from another card: same lead, renewed consent, no duplicates.
await db.exec("update subscribers set unsubscribed_at = now(), consented_at = now() - interval '1 day' where email='ana@example.com'");
const r3 = await signup("julio", "Ana T.", "ana@example.com");
ok("same email goes to the open lead", r3.rows[0].lead_id === lead1 && r3.rows[0].created === false);
ok("one subscriber per email", (await one("select count(*)::int n from subscribers where email='ana@example.com'")).n === 1);
const s3 = await one("select * from subscribers where email='ana@example.com'");
ok("signing up again reactivates and renews consent", s3.unsubscribed_at === null && s3.card === "julio" && s3.name === "Ana T." && s3.company === "Torres Realty" && new Date(s3.consented_at) > new Date(Date.now() - 60_000));
ok("lead keeps its owner and company", (await one(`select owner_id, company from leads where id='${lead1}'`)).owner_id === A);
ok("second note added", (await one(`select count(*)::int n from lead_activities where lead_id='${lead1}'`)).n === 2);

// A lead that is no longer open gets a new one.
await db.exec(`update leads set status='lost' where id='${lead1}'`);
const r4 = await signup("adrian", "Ana Torres", "ana@example.com");
ok("closed lead → new lead", r4.rows[0].created === true && r4.rows[0].lead_id !== lead1);

// A card added to the website later.
const r5 = await signup("maria", "Cy", "cy@x.co");
ok("unknown card is added without owner", (await one("select person_name, owner_id from business_cards where slug='maria'")).owner_id === null);
ok("its lead goes to the default owner", (await one(`select owner_id from leads where id='${r5.rows[0].lead_id}'`)).owner_id === B);
ok("note names it from the slug", (await one(`select summary from lead_activities where lead_id='${r5.rows[0].lead_id}'`)).summary.includes("tarjeta de Maria"));

// Owner who is no longer staff → default owner.
await db.exec(`update business_cards set owner_id='${X}' where slug='maria'`);
const r6 = await signup("maria", "Di", "di@x.co");
ok("non-staff card owner ignored", (await one(`select owner_id from leads where id='${r6.rows[0].lead_id}'`)).owner_id === B);

// English notes.
await db.exec("update app_settings set staff_lang='en'");
const r7 = await signup("adrian", "Ed", "ed@x.co", "EdCo");
ok("note in English", (await one(`select summary from lead_activities where lead_id='${r7.rows[0].lead_id}'`)).summary === "Signed up for updates from Adrian Gerig's business card (company: EdCo).");

// Bad input.
ok("bad card refused", !!(await signup("../x", "N", "n@x.co")).error);
ok("bad email refused", !!(await signup("adrian", "N", "nope")).error);
ok("missing name refused", !!(await signup("adrian", "  ", "n@x.co")).error);

// Access.
ok("staff read subscribers", ((await as(A, "select id from subscribers")).rows?.length ?? 0) >= 4);
ok("admin reads subscribers", ((await as(B, "select id from subscribers")).rows?.length ?? 0) >= 4);
ok("subcontractor sees none", (await as(X, "select id from subscribers")).rows?.length === 0);
ok("subcontractor sees no cards", (await as(X, "select slug from business_cards")).rows?.length === 0);
ok("admin marks an unsubscribe", !(await as(B, "update subscribers set unsubscribed_at=now() where email='bo@li.co'")).error
  && (await one("select unsubscribed_at from subscribers where email='bo@li.co'")).unsubscribed_at !== null);
ok("staff can't edit the email", !!(await as(A, "update subscribers set email='z@z.co' where email='bo@li.co'")).error);
ok("staff can't insert subscribers", !!(await as(A, "insert into subscribers(email,name) values ('h@x.co','H')")).error);
ok("staff can't delete subscribers", !!(await as(A, "delete from subscribers")).error);
ok("subcontractor can't unsubscribe anyone", (await as(X, "update subscribers set unsubscribed_at=now() returning id")).rows?.length === 0);
await as(B, `update business_cards set owner_id='${B}' where slug='julio'`);
ok("admin can't change a card's owner", (await one("select owner_id from business_cards where slug='julio'")).owner_id === null);
await as(A, `update business_cards set owner_id='${B}' where slug='julio'`);
ok("super admin sets a card's owner", (await one("select owner_id from business_cards where slug='julio'")).owner_id === B);
ok("super admin can't rename a card", !!(await as(A, "update business_cards set slug='j' where slug='julio'")).error);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
