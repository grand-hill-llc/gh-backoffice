// Applying Supabase Realtime changes (migration 0022) to what a page already shows.
// Pure logic, tested in tests/unit/live.test.mts; the subscription itself is in realtime.ts.

export type ChangeEvent = "INSERT" | "UPDATE" | "DELETE";

/** One database change as Realtime delivers it: the new row, or for a delete only the old id. */
export type Change<T> = { eventType: ChangeEvent; new: Partial<T>; old: Partial<T> };

/**
 * A list after one change: a new row is added once (the page may have added it already after its
 * own save), a changed row is merged, a deleted row goes away.
 */
export function applyChange<T extends { id: string }>(list: T[], c: Change<T>): T[] {
  if (c.eventType === "DELETE") {
    const id = c.old.id;
    return id ? list.filter((x) => x.id !== id) : list;
  }
  const row = c.new;
  if (!row.id) return list;
  const i = list.findIndex((x) => x.id === row.id);
  if (i === -1) return c.eventType === "INSERT" ? [...list, row as T] : list;
  const next = [...list];
  next[i] = { ...next[i], ...row };
  return next;
}

type ConversationRow = { id?: string; lead_id?: string | null; last_message_at?: string | null };

/**
 * The lead that just got a message from the person, or null. A conversation's last_message_at only
 * moves when the person writes (our replies set last_reply_at), so a new value means a new message.
 * seen holds the last value of each conversation and is updated here.
 */
export function incomingLeadId(seen: Map<string, string | null>, row: ConversationRow): string | null {
  if (!row.id) return null;
  const at = row.last_message_at ?? null;
  const before = seen.has(row.id) ? seen.get(row.id) : undefined;
  seen.set(row.id, at);
  if (!at || !row.lead_id || before === at) return null;
  return row.lead_id;
}

/** "(2) Grand Hill · Back Office" while there are leads with news; the title alone otherwise. */
export function titleWithCount(base: string, count: number): string {
  return count > 0 ? `(${count}) ${base}` : base;
}
