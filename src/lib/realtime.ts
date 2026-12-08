// Listening to database changes with Supabase Realtime (migration 0022). Realtime applies the same
// Row Level Security as any read, so each person only hears about rows they can see.

import { useEffect, useRef } from "react";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Change } from "./live";

let channels = 0;

/**
 * Calls onChange for every insert, update and delete in a public table, optionally filtered
 * ("lead_id=eq.<uuid>"). onReconnect runs when the connection comes back after a drop (sleep, network),
 * since changes made meanwhile were missed: the page reloads its data then.
 */
export function useTableChanges<T extends Record<string, unknown>>(
  table: string,
  filter: string | null,
  onChange: (c: Change<T>) => void,
  options: { enabled?: boolean; onReconnect?: () => void } = {},
) {
  const handlers = useRef({ onChange, onReconnect: options.onReconnect });
  handlers.current = { onChange, onReconnect: options.onReconnect };
  const enabled = options.enabled ?? true;

  useEffect(() => {
    if (!enabled) return;
    let connectedBefore = false;
    const channel = supabase
      .channel(`live-${table}-${++channels}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table, ...(filter ? { filter } : {}) },
        (p: RealtimePostgresChangesPayload<T>) =>
          handlers.current.onChange({
            eventType: p.eventType,
            new: (p.new ?? {}) as Partial<T>,
            old: (p.old ?? {}) as Partial<T>,
          }),
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (connectedBefore) handlers.current.onReconnect?.();
        connectedBefore = true;
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [table, filter, enabled]);
}
