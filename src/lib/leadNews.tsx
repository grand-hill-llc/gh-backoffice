// Leads with news since the person last opened them: a message from Messenger or Instagram, or a
// new lead from the website or a business card. Shown as a count next to Leads in the menu, a mark
// on the row and in the browser tab's title. Opening the lead clears it. Kept in memory for the
// session; a reload starts again from zero.

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { matchPath, useLocation } from "react-router-dom";
import { supabase } from "./supabase";
import { useTableChanges } from "./realtime";
import { incomingLeadId, titleWithCount } from "./live";

type ConversationRow = { id: string; lead_id: string | null; last_message_at: string | null };
type LeadRow = { id: string; created_by: string | null };

const LeadNews = createContext<ReadonlySet<string>>(new Set());

/** Lead ids with news; empty outside the staff layout. */
export const useLeadNews = () => useContext(LeadNews);

export function LeadNewsProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [news, setNews] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(new Map<string, string | null>());
  const location = useLocation();
  const open = matchPath("/leads/:id/*", location.pathname)?.params.id ?? null;
  const openRef = useRef(open);
  openRef.current = open;

  const add = (leadId: string) => {
    if (leadId === openRef.current) return; // already looking at it
    setNews((s) => (s.has(leadId) ? s : new Set(s).add(leadId)));
  };

  // What each conversation looked like when the app opened, so only later messages count.
  const loadSeen = async () => {
    const { data } = await supabase.from("meta_conversations").select("id, last_message_at");
    for (const c of (data ?? []) as { id: string; last_message_at: string | null }[]) seen.current.set(c.id, c.last_message_at);
  };
  useEffect(() => {
    if (enabled) void loadSeen();
  }, [enabled]);

  useTableChanges<ConversationRow>(
    "meta_conversations",
    null,
    (c) => {
      if (c.eventType === "DELETE") return;
      const leadId = incomingLeadId(seen.current, c.new);
      if (leadId) add(leadId);
    },
    { enabled, onReconnect: loadSeen },
  );

  // Leads nobody on the team created: the website form, business cards, a first message.
  useTableChanges<LeadRow>(
    "leads",
    null,
    (c) => {
      if (c.eventType === "INSERT" && c.new.id && !c.new.created_by) add(c.new.id);
      if (c.eventType === "DELETE" && c.old.id) {
        const id = c.old.id;
        setNews((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : s));
      }
    },
    { enabled },
  );

  // Opening a lead clears its mark.
  useEffect(() => {
    if (open) setNews((s) => (s.has(open) ? new Set([...s].filter((x) => x !== open)) : s));
  }, [open]);

  // The count in the tab's title, for when the app is in another tab.
  const baseTitle = useRef(document.title.replace(/^\(\d+\) /, ""));
  useEffect(() => {
    document.title = titleWithCount(baseTitle.current, news.size);
  }, [news]);
  useEffect(() => () => void (document.title = baseTitle.current), []);

  return <LeadNews.Provider value={news}>{children}</LeadNews.Provider>;
}
