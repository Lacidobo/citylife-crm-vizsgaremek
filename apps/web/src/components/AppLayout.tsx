import {
  BarChart3,
  Beef,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ExternalLink,
  FileText,
  Ghost,
  Handshake,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  UserCog,
  UsersRound,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { isAuthError } from "../api/client";
import { useCrm } from "../api/crm";
import { useBusinessSearchEnabled, useFreshFeatures, useProjects } from "../api/modules";
import { ROLE_LABEL } from "../lib/format";
import { statusCounts } from "../lib/leads";
import { clearNotificationDevice } from "../lib/notification-badge";
import { scopeLeads, useOwnerScope } from "../lib/owner-scope";
import { useUsageTracking } from "../lib/usage";
import { useWebMcpTools } from "../lib/webmcp";
import { Avatar } from "./Avatar";
import { NotificationPopup } from "./NotificationPopup";
import { NotificationsButton } from "./Notifications";
import { AuthGate, ErrorPanel, LoadingPage } from "./PageState";
import { RouteScrollRestoration } from "./RouteScrollRestoration";

interface NavItem {
  to: string;
  /** Külső hivatkozás: új lapon nyílik (a régi menü irodai linkjei). */
  external?: boolean;
  label: string;
  icon: ReactNode;
  count?: number;
  soon?: boolean;
  beta?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  icon: ReactNode;
  items: NavItem[];
}

const CRUMBS: Record<string, string> = {
  "": "Irányítópult",
  ugyfelek: "Ügyfelek",
  partnerek: "Partnerek",
  feladatok: "Saját feladatok",
  ingatlanok: "Fantom Ingatlanok",
  naptar: "Naptár",
  irodafoglalas: "Irodafoglalás",
  dokumentumok: "Dokumentumok",
  "fresh-meat": "Fresh Meat",
  orient: "Orient Park",
  projektek: "Projektek",
  "uzleti-hirdetok": "Üzleti hirdetők",
  audit: "Audit",
  munkatarsak: "Munkatársak",
  ertesitesek: "Értesítések",
  beallitasok: "Beállítások",
  admin: "Adminisztráció",
};

export function AppLayout() {
  const { data, isLoading, error, refetch } = useCrm();
  const { scope } = useOwnerScope(data?.viewer.id ?? "");
  const businessSearch = useBusinessSearchEnabled();
  const fresh = useFreshFeatures();
  const projects = useProjects();
  useUsageTracking(Boolean(data));
  useWebMcpTools(Boolean(data));
  const [navOpen, setNavOpen] = useState(false);
  const [groups, setGroups] = useState<Record<string, boolean>>({
    work: true,
    estate: true,
    projects: true,
    tools: false,
    office: false,
  });
  const location = useLocation();
  const navigate = useNavigate();

  if (isLoading) return <LoadingPage />;
  if (error) {
    if (isAuthError(error)) return <AuthGate error={error} />;
    return <ErrorPanel error={error} onRetry={() => refetch()} />;
  }
  if (!data) return <LoadingPage />;

  const { viewer, team } = data;
  // Az oldalsávi jelvények (esedékes, aktív) a választott nézetből számolnak: alapból a saját teendők.
  const leads = scopeLeads(data.leads, viewer, scope);
  const counts = statusCounts(leads);
  const active = counts.active;
  const due = counts.due;

  const navGroups: NavGroup[] = [
    {
      id: "work",
      label: "Munkaterület",
      icon: <UsersRound size={17} />,
      items: [
        {
          to: "/",
          label: "Irányítópult",
          icon: <LayoutDashboard size={16} />,
          count: due || undefined,
        },
        {
          to: "/ugyfelek",
          label: "Ügyfelek",
          icon: <UsersRound size={16} />,
          count: active || undefined,
        },
        { to: "/partnerek", label: "Partnerek", icon: <Handshake size={16} /> },
        { to: "/naptar", label: "Naptár", icon: <CalendarDays size={16} /> },
        { to: "/irodafoglalas", label: "Irodafoglalás", icon: <CalendarClock size={16} /> },
      ],
    },
    {
      id: "estate",
      label: "Ingatlanok",
      icon: <Building2 size={17} />,
      items: [
        { to: "/ingatlanok", label: "Fantom Ingatlanok", icon: <Ghost size={16} /> },
        ...(fresh.data?.enabled
          ? [
              {
                to: "/fresh-meat",
                label: "Fresh Meat",
                icon: <Beef size={16} />,
                beta: true,
              },
            ]
          : []),
        {
          to: "https://iroda.ingatlan.com/citylifedebrecen",
          external: true,
          label: "City Life saját kínálat",
          icon: <Home size={16} />,
        },
      ],
    },
    {
      id: "projects",
      label: "Projektek",
      icon: <Home size={17} />,
      items: [
        ...(projects.data?.projects ?? [])
          .filter((project) => project.active)
          .map((project) => ({
            to: `/projektek/${project.id}`,
            label: project.name,
            icon: <Home size={16} />,
            count: project.counts.available || undefined,
          })),
        { to: "/projektek", label: "Összes projekt", icon: <LayoutGrid size={16} /> },
      ],
    },
    {
      id: "tools",
      label: "Eszközök",
      icon: <CalendarClock size={17} />,
      items: [
        ...(businessSearch.data?.enabled
          ? [
              {
                to: "/uzleti-hirdetok",
                label: "Üzleti hirdetők keresése",
                icon: <Building2 size={16} />,
                beta: true,
              },
            ]
          : []),
      ],
    },
    {
      id: "office",
      label: "Iroda",
      icon: <FileText size={17} />,
      items: [
        { to: "/dokumentumok", label: "Dokumentumok", icon: <FileText size={16} /> },
        { to: "/audit", label: "Audit", icon: <BarChart3 size={16} /> },
        { to: "/munkatarsak", label: "Munkatársak", icon: <UserCog size={16} /> },
        { to: "/beallitasok", label: "Beállítások", icon: <Settings size={16} /> },
        ...(viewer.role === "admin"
          ? [{ to: "/admin", label: "Adminisztráció", icon: <ShieldCheck size={16} /> }]
          : []),
      ],
    },
  ];

  const crumbs = location.pathname.split("/").filter(Boolean);
  const section = crumbs[0] ?? "";
  const crumbLabel = CRUMBS[section] ?? "Irányítópult";
  const detail = crumbs.length > 1;

  return (
    <div className="app">
      <RouteScrollRestoration />
      <aside className="sidebar" data-open={navOpen} aria-label="Főmenü">
        <Link to="/" className="brand" onClick={() => setNavOpen(false)}>
          <span className="brand-mark">
            <img src="/city-life-logo.png" alt="" width={48} height={48} />
          </span>
          <div>
            <b>CITY LIFE</b>
            <small>Ügyfélfolyamat</small>
          </div>
        </Link>

        <div className="team-chip">
          <i aria-hidden="true" />
          <span>{team.length} aktív kolléga</span>
          <ShieldCheck size={15} className="spacer-icon" aria-label="Access-védett" />
        </div>

        <nav className="nav" aria-label="Oldalak">
          {navGroups.map((group) => {
            const isOpen = groups[group.id] !== false;
            return (
              <div key={group.id} className="nav-group" data-open={isOpen}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setGroups((current) => ({ ...current, [group.id]: !isOpen }))}
                >
                  {group.icon}
                  <span>{group.label}</span>
                  <ChevronDown size={15} className="chev" />
                </button>
                <div className="nav-items">
                  {group.items.map((item) =>
                    item.external ? (
                      <a
                        key={item.to}
                        href={item.to}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nav-link"
                        onClick={() => setNavOpen(false)}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                        <ExternalLink size={13} className="nav-external" aria-label="új lapon" />
                      </a>
                    ) : (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.to === "/" || item.to === "/projektek"}
                        className="nav-link"
                        onClick={() => setNavOpen(false)}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                        {item.count ? <span className="count">{item.count}</span> : null}
                        {item.soon ? <span className="soon">hamarosan</span> : null}
                        {item.beta ? <span className="soon">Beta</span> : null}
                      </NavLink>
                    ),
                  )}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="me">
          <Avatar name={viewer.name} src={viewer.avatarUrl} />
          <div className="grow">
            <b>{viewer.name}</b>
            <small>{ROLE_LABEL[viewer.role] ?? viewer.role}</small>
          </div>
          <a
            className="icon-btn"
            href="/cdn-cgi/access/logout"
            onClick={async (event) => {
              event.preventDefault();
              await Promise.race([
                clearNotificationDevice(),
                new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
              ]);
              window.location.assign("/cdn-cgi/access/logout");
            }}
            aria-label="Kilépés"
            title="Kilépés"
          >
            <LogOut size={17} />
          </a>
        </div>
      </aside>

      {navOpen ? (
        <button
          type="button"
          className="scrim"
          aria-label="Menü bezárása"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="btn btn-ghost btn-icon menu-button"
            aria-label={navOpen ? "Menü bezárása" : "Menü megnyitása"}
            aria-expanded={navOpen}
            onClick={() => setNavOpen((value) => !value)}
          >
            {navOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <nav className="crumbs" aria-label="Hol vagyok">
            <span className="hide-sm">City Life / </span>
            <b>{crumbLabel}</b>
            {detail ? (
              <span>
                {" / "}
                {section === "projektek"
                  ? (projects.data?.projects.find((p) => p.id === crumbs[1])?.name ?? "Projekt")
                  : section !== "ugyfelek"
                    ? "Részletek"
                    : crumbs[1] === "uj"
                      ? "Új ügyfél"
                      : "Ügyfélkarton"}
              </span>
            ) : null}
          </nav>

          <span className="spacer" />

          <form
            className="search"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("q");
              const query = typeof value === "string" ? value.trim() : "";
              navigate(query ? `/ugyfelek?q=${encodeURIComponent(query)}` : "/ugyfelek");
            }}
          >
            <Search size={16} aria-hidden="true" />
            <input
              className="input"
              type="search"
              name="q"
              placeholder="Ügyfél, telefon, helyszín…"
              aria-label="Keresés az ügyfelek között"
            />
          </form>

          <NotificationsButton key={viewer.id} />
          <NotificationPopup key={viewer.id} userId={viewer.id} />
        </header>

        <main className="page" id="tartalom">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
