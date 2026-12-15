// Ordering the Leads list by column headers (src/lib/leadSort.ts).
import { defaultCompare, leadComparator, nextSort, type SortableLead } from "../../src/lib/leadSort.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };

const lead = (id: string, o: Partial<SortableLead> = {}): SortableLead => ({
  id, name: id, status: "new", owner_id: null, next_follow_up: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...o,
});
const owners: Record<string, string> = { u1: "Adrian Gerig", u2: "beatriz López" };
const ids = (list: SortableLead[]) => list.map((l) => l.id).join(",");

// Click cycle: first direction, reversed, back to the default.
ok("first click on activity is newest first", JSON.stringify(nextSort(null, "activity")) === '{"key":"activity","dir":"desc"}');
ok("second click reverses", JSON.stringify(nextSort({ key: "activity", dir: "desc" }, "activity")) === '{"key":"activity","dir":"asc"}');
ok("third click goes back to default", nextSort({ key: "activity", dir: "asc" }, "activity") === null);
ok("first click on follow-up is ascending", nextSort(null, "followUp")?.dir === "asc");
ok("another column starts fresh", JSON.stringify(nextSort({ key: "activity", dir: "asc" }, "contact")) === '{"key":"contact","dir":"asc"}');

const a = lead("a", { name: "Donna", status: "contacted", owner_id: "u1", next_follow_up: "2026-12-15", created_at: "2026-12-10T00:00:00Z" });
const b = lead("b", { name: "adrian", status: "new", owner_id: "u2", next_follow_up: "2026-11-29" });
const c = lead("c", { name: "Éddy", status: "qualified", owner_id: null, next_follow_up: null });
const d = lead("d", { name: "Messenger · 1159", status: "lost", owner_id: "u1", next_follow_up: "2026-12-08", updated_at: "2026-12-14T00:00:00Z" });
const all = [a, b, c, d];
const ctx = {
  lastActivity: new Map([["a", "2026-12-15T10:00:00Z"], ["b", "2026-11-29T09:00:00Z"], ["d", "2026-12-14T08:00:00Z"]]),
  ownerOf: (l: SortableLead) => (l.owner_id ? owners[l.owner_id] : ""),
  locale: "es",
};
const sorted = (sort: Parameters<typeof leadComparator>[0], open = true) => ids([...all].sort(leadComparator(sort, open, ctx)));

ok("default open: overdue follow-up first, undated last", sorted(null) === "b,d,a,c");
ok("default other views: last updated first", sorted(null, false).startsWith("d,"));
ok("defaultCompare matches null sort", ids([...all].sort(defaultCompare(true))) === sorted(null));
ok("activity desc: latest first, no activity last", sorted({ key: "activity", dir: "desc" }) === "a,d,b,c");
ok("activity asc: oldest first, no activity still last", sorted({ key: "activity", dir: "asc" }) === "b,d,a,c");
ok("contact A→Z ignores case and accents", sorted({ key: "contact", dir: "asc" }) === "b,a,c,d");
ok("contact Z→A", sorted({ key: "contact", dir: "desc" }) === "d,c,a,b");
ok("stage follows the pipeline", sorted({ key: "status", dir: "asc" }) === "b,a,c,d");
ok("stage reversed", sorted({ key: "status", dir: "desc" }) === "d,c,a,b");
ok("owner A→Z, unassigned last, ties by default order", sorted({ key: "owner", dir: "asc" }) === "d,a,b,c");
ok("owner Z→A, unassigned still last", sorted({ key: "owner", dir: "desc" }) === "b,d,a,c");
ok("follow-up desc, undated still last", sorted({ key: "followUp", dir: "desc" }) === "a,d,b,c");

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
