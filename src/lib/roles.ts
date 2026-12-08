export type Role = "super_admin" | "admin" | "subcontractor" | "reviewer";

export const STAFF: Role[] = ["super_admin", "admin"];
/** Who works with leads: the team, and an outside reviewer (e.g. Meta App Review, migration 0023) who sees nothing else. */
export const LEAD_ROLES: Role[] = [...STAFF, "reviewer"];

export type NavKey = "dashboard" | "leads" | "subscribers" | "bids" | "clients" | "subcontractors" | "projects" | "content" | "exports" | "team" | "settings" | "portal";
export type NavItem = { to: string; key: NavKey; roles: Role[] };

export type NavSectionKey = "sales" | "operations" | "marketing" | "admin";
/** A group of sidebar entries under a small title (i18n navSections.*); null for the entries without a title. */
export type NavSection = { key: NavSectionKey | null; items: NavItem[] };

/**
 * Sidebar entries (labels in i18n nav.*), grouped in the order of the business: a lead becomes a bid,
 * a won bid a client and a project with its subcontractors. Visibility here is convenience only:
 * the database (RLS) is what enforces access.
 */
export const NAV_SECTIONS: NavSection[] = [
  { key: null, items: [{ to: "/dashboard", key: "dashboard", roles: STAFF }] },
  {
    key: "sales",
    items: [
      { to: "/leads", key: "leads", roles: LEAD_ROLES },
      { to: "/bids", key: "bids", roles: STAFF },
      { to: "/clientes", key: "clients", roles: STAFF },
    ],
  },
  {
    key: "operations",
    items: [
      { to: "/proyectos", key: "projects", roles: STAFF },
      { to: "/subcontratistas", key: "subcontractors", roles: STAFF },
    ],
  },
  {
    key: "marketing",
    items: [
      { to: "/contenido", key: "content", roles: STAFF },
      { to: "/suscriptores", key: "subscribers", roles: STAFF },
    ],
  },
  {
    key: "admin",
    items: [
      { to: "/exportar", key: "exports", roles: STAFF },
      { to: "/equipo", key: "team", roles: ["super_admin"] },
      { to: "/configuracion", key: "settings", roles: ["super_admin"] },
    ],
  },
  { key: null, items: [{ to: "/portal", key: "portal", roles: ["subcontractor"] }] },
];

/** Every entry, in menu order. */
export const NAV: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);

/** The sections a role sees, without the entries it can't open; a section left empty is not shown. */
export function navFor(role: Role): NavSection[] {
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(role)) })).filter((s) => s.items.length > 0);
}

export function homeFor(role: Role): string {
  if (role === "subcontractor") return "/portal";
  if (role === "reviewer") return "/leads";
  return "/dashboard";
}

/** The menu section holding the page at pathname ("/bids/123" → "sales"), or null. */
export function sectionFor(sections: NavSection[], pathname: string): NavSectionKey | null {
  for (const s of sections) {
    if (s.items.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`))) return s.key;
  }
  return null;
}
