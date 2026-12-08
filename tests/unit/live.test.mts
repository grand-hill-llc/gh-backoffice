// Applying Realtime changes (src/lib/live.ts, migration 0022).
import { applyChange, incomingLeadId, titleWithCount } from "../../src/lib/live.ts";

let pass = 0, fail = 0;
const ok = (n: string, c: unknown) => { if (c) pass++; else { fail++; console.log("FAIL", n); } };

type Row = { id: string; summary: string; kind?: string };
const list: Row[] = [{ id: "a", summary: "uno" }, { id: "b", summary: "dos" }];

ok("insert adds", applyChange(list, { eventType: "INSERT", new: { id: "c", summary: "tres" }, old: {} }).map((x) => x.id).join() === "a,b,c");
ok("insert already there (own save) is not doubled", applyChange(list, { eventType: "INSERT", new: { id: "a", summary: "uno" }, old: {} }).length === 2);
const upd = applyChange(list, { eventType: "UPDATE", new: { id: "b", summary: "DOS" }, old: {} });
ok("update merges", upd[1].summary === "DOS" && upd.length === 2);
ok("update keeps other fields", applyChange([{ id: "a", summary: "x", kind: "note" }], { eventType: "UPDATE", new: { id: "a", summary: "y" }, old: {} })[0].kind === "note");
ok("update of a row not shown is ignored", applyChange(list, { eventType: "UPDATE", new: { id: "z", summary: "?" }, old: {} }).length === 2);
ok("delete removes", applyChange(list, { eventType: "DELETE", new: {}, old: { id: "a" } }).map((x) => x.id).join() === "b");
ok("delete without id changes nothing", applyChange(list, { eventType: "DELETE", new: {}, old: {} }) === list);
ok("row without id changes nothing", applyChange(list, { eventType: "INSERT", new: { summary: "?" }, old: {} }) === list);
ok("original list untouched", list.length === 2 && list[1].summary === "dos");

// incoming messages: last_message_at only moves when the person writes.
const seen = new Map<string, string | null>([["c1", "2026-12-08T10:00:00Z"]]);
ok("new message on a known conversation", incomingLeadId(seen, { id: "c1", lead_id: "L1", last_message_at: "2026-12-08T10:05:00Z" }) === "L1");
ok("same time again (our reply updated the row)", incomingLeadId(seen, { id: "c1", lead_id: "L1", last_message_at: "2026-12-08T10:05:00Z" }) === null);
ok("new conversation without lead yet", incomingLeadId(seen, { id: "c2", lead_id: null, last_message_at: null }) === null);
ok("then linked to its lead with the first message", incomingLeadId(seen, { id: "c2", lead_id: "L2", last_message_at: "2026-12-08T11:00:00Z" }) === "L2");
ok("conversation unseen when the app opened counts", incomingLeadId(new Map(), { id: "c3", lead_id: "L3", last_message_at: "2026-12-08T12:00:00Z" }) === "L3");
ok("no id", incomingLeadId(seen, { lead_id: "L1", last_message_at: "x" }) === null);

ok("title with count", titleWithCount("Grand Hill · Back Office", 2) === "(2) Grand Hill · Back Office");
ok("title without count", titleWithCount("Grand Hill · Back Office", 0) === "Grand Hill · Back Office");

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
