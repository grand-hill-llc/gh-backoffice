// Sidebar sections by role (src/lib/roles.ts).
import { homeFor, NAV, navFor, sectionFor } from "../../src/lib/roles.ts";

let pass = 0, fail = 0;
const ok = (n: string, c: unknown) => { if (c) pass++; else { fail++; console.log("FAIL", n); } };
const shape = (r: Parameters<typeof navFor>[0]) => navFor(r).map((s) => `${s.key ?? "-"}:${s.items.map((i) => i.key).join("+")}`).join(" | ");

ok("super admin", shape("super_admin") === "-:dashboard | sales:leads+bids+clients | operations:projects+subcontractors | marketing:content+subscribers | admin:exports+team+settings");
ok("admin: no team or settings", shape("admin") === "-:dashboard | sales:leads+bids+clients | operations:projects+subcontractors | marketing:content+subscribers | admin:exports");
ok("subcontractor: only its portal, no titles", shape("subcontractor") === "-:portal");
ok("reviewer: only Leads, under Sales", shape("reviewer") === "sales:leads");
ok("reviewer lands on Leads", homeFor("reviewer") === "/leads");
ok("staff land on the overview", homeFor("admin") === "/dashboard" && homeFor("super_admin") === "/dashboard");
ok("subcontractor lands on the portal", homeFor("subcontractor") === "/portal");
const sa = navFor("super_admin");
ok("section of a page", sectionFor(sa, "/bids") === "sales" && sectionFor(sa, "/subcontratistas/x/editar") === "operations");
ok("overview has no section", sectionFor(sa, "/dashboard") === null);
ok("no prefix false match", sectionFor(sa, "/leadsx") === null);
ok("every route once", new Set(NAV.map((i) => i.to)).size === NAV.length);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
