import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { Logo } from "../components/ui";
import UserMenu from "./UserMenu";
import { useT } from "../i18n";
import { LEAD_ROLES, navFor, sectionFor, type NavSection, type NavSectionKey } from "../lib/roles";
import { LeadNewsProvider, useLeadNews } from "../lib/leadNews";

/** How many leads have news, next to Leads in the menu. */
function LeadsBadge() {
  const t = useT();
  const count = useLeadNews().size;
  if (!count) return null;
  return (
    <span className="nav-badge" aria-label={t.leads.newsCount(count)}>
      {count}
    </span>
  );
}

const OPEN_KEY = "gh.nav.open";

function readOpen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * The menu: sections fold, the one holding the current page opens by itself and the choice is
 * remembered on this device. With a single section (a reviewer) there's nothing to fold.
 */
function SidebarNav({ sections, onNavigate }: { sections: NavSection[]; onNavigate: () => void }) {
  const t = useT();
  const { pathname } = useLocation();
  const news = useLeadNews().size;
  const current = sectionFor(sections, pathname);
  const [openKeys, setOpenKeys] = useState(readOpen);
  const foldable = sections.filter((s) => s.key).length > 1;

  useEffect(() => {
    if (current) setOpenKeys((o) => (o.has(current) ? o : new Set(o).add(current)));
  }, [current]);
  useEffect(() => {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...openKeys]));
  }, [openKeys]);

  const toggle = (key: NavSectionKey) =>
    setOpenKeys((o) => {
      const next = new Set(o);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <nav aria-label={t.nav.main}>
      {sections.map((section, i) => {
        const key = section.key;
        const expanded = !key || !foldable || openKeys.has(key);
        const listId = key ? `nav-list-${key}` : undefined;
        return (
          <div className="nav-section" key={key ?? `top-${i}`}>
            {key &&
              (foldable ? (
                <button
                  type="button"
                  className="nav-section-title nav-section-toggle"
                  id={`nav-${key}`}
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => toggle(key)}
                >
                  {t.navSections[key]}
                  {!expanded && key === current && <span className="nav-here" aria-hidden="true" />}
                  {!expanded && section.items.some((it) => it.key === "leads") && news > 0 && (
                    <span className="nav-badge" aria-label={t.leads.newsCount(news)}>{news}</span>
                  )}
                  <svg className="nav-chevron" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
                    <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </button>
              ) : (
                <p className="nav-section-title" id={`nav-${key}`}>{t.navSections[key]}</p>
              ))}
            {expanded && (
              <ul className="nav-list" id={listId} aria-labelledby={key ? `nav-${key}` : undefined}>
                {section.items.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} className="nav-link" onClick={onNavigate}>
                      {t.nav[item.key]}
                      {item.key === "leads" && <LeadsBadge />}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export default function AppLayout() {
  const { profile, session, signOut } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!profile) return null;

  const sections = navFor(profile.role);
  const who = profile.full_name || session?.user.email || "";

  return (
    <LeadNewsProvider enabled={LEAD_ROLES.includes(profile.role)}>
      <div className="app gh">
        <div className="app-topbar gh-inverse">
          <Logo surface="inverse" height={28} />
          <button
            className="gh-btn gh-btn-secondary gh-btn-sm"
            type="button"
            aria-expanded={open}
            aria-controls="sidebar"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t.nav.close : t.nav.menu}
            {!open && <LeadsBadge />}
          </button>
        </div>

        <aside id="sidebar" className={`sidebar gh-inverse${open ? " is-open" : ""}`}>
          <div className="sidebar-top">
            <Logo surface="inverse" height={34} className="sidebar-mark" />
            <SidebarNav sections={sections} onNavigate={() => setOpen(false)} />
          </div>

          <UserMenu name={who} role={t.roles[profile.role]} onSignOut={signOut} />
        </aside>

        <main className="app-main">
          <div className="app-content">
            <Outlet />
          </div>
        </main>
      </div>
    </LeadNewsProvider>
  );
}
