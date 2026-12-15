// Ordering of the Leads list: the default per view, or by a column header the user clicked.
import type { LeadStatus } from "./leads";

export type LeadSortKey = "contact" | "status" | "owner" | "followUp" | "activity";
export type SortDir = "asc" | "desc";
export type LeadSort = { key: LeadSortKey; dir: SortDir } | null;

/** Direction of a column's first click: latest activity first, nearest follow-up first, names A→Z. */
export const FIRST_DIR: Record<LeadSortKey, SortDir> = {
  contact: "asc",
  status: "asc",
  owner: "asc",
  followUp: "asc",
  activity: "desc",
};

/** Clicking a header: first direction → the other one → back to the default order. */
export function nextSort(current: LeadSort, key: LeadSortKey): LeadSort {
  if (!current || current.key !== key) return { key, dir: FIRST_DIR[key] };
  if (current.dir === FIRST_DIR[key]) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return null;
}

const STAGE_ORDER: LeadStatus[] = ["new", "contacted", "qualified", "converted", "lost"];

export type SortableLead = {
  id: string;
  name: string;
  status: LeadStatus;
  owner_id: string | null;
  next_follow_up: string | null;
  created_at: string;
  updated_at: string;
};

export type SortContext = {
  /** Latest activity per lead (ISO). */
  lastActivity: Map<string, string>;
  /** Owner's display name per lead; empty when unassigned. */
  ownerOf: (lead: SortableLead) => string;
  locale: string;
};

/** Open leads by next follow-up (overdue first, undated last); the rest newest first. */
export function defaultCompare(openView: boolean) {
  return (a: SortableLead, b: SortableLead) => {
    if (openView) return (a.next_follow_up ?? "9999").localeCompare(b.next_follow_up ?? "9999") || b.created_at.localeCompare(a.created_at);
    return b.updated_at.localeCompare(a.updated_at);
  };
}

/** Comparator for the list. Empty values (no follow-up, no activity, unassigned) always go last. */
export function leadComparator(sort: LeadSort, openView: boolean, ctx: SortContext) {
  const fallback = defaultCompare(openView);
  if (!sort) return fallback;
  const collator = new Intl.Collator(ctx.locale, { sensitivity: "base", numeric: true });
  const value = (l: SortableLead): string | number | null => {
    switch (sort.key) {
      case "contact": return l.name.trim() || null;
      case "status": return STAGE_ORDER.indexOf(l.status);
      case "owner": return ctx.ownerOf(l) || null;
      case "followUp": return l.next_follow_up;
      case "activity": return ctx.lastActivity.get(l.id) ?? null;
    }
  };
  const sign = sort.dir === "asc" ? 1 : -1;
  return (a: SortableLead, b: SortableLead) => {
    const va = value(a), vb = value(b);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
      return fallback(a, b);
    }
    const c = typeof va === "number" && typeof vb === "number"
      ? va - vb
      : sort.key === "contact" || sort.key === "owner"
        ? collator.compare(String(va), String(vb))
        : String(va).localeCompare(String(vb));
    return sign * c || fallback(a, b);
  };
}
