import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Gift,
  Handshake,
  Phone,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCrm } from "../api/crm";
import { Avatar } from "../components/Avatar";
import { LeadsTable } from "../components/LeadsTable";
import { OwnerScopeSwitch } from "../components/OwnerScopeSwitch";
import { EmptyState } from "../components/PageState";
import { QuickCalendarDialog } from "../components/QuickCalendarDialog";
import {
  dateKey,
  dateTime,
  isOverdue,
  noteKindLabel,
  shortDate,
  telHref,
  todayKey,
} from "../lib/format";
import { greeting } from "../lib/greeting";
import {
  createdThisMonth,
  dueLeads,
  overdueCount,
  ownerSummaries,
  recentActivity,
  statusCounts,
  upcomingLeads,
} from "../lib/leads";
import { scopeLeads, scopeNotes, useOwnerScope } from "../lib/owner-scope";
import { NewLeadDialog } from "./NewLead";
import { PersonalTaskInbox } from "./Tasks";

const tomorrowKey = (day: string): string => {
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
};

const todayLabel = () =>
  new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date());

const monthLabel = () =>
  new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "long" }).format(
    new Date(),
  );

export function Dashboard() {
  const { data } = useCrm();
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const { scope } = useOwnerScope(data?.viewer.id ?? "");
  if (!data) return null;
  const { viewer, team } = data;
  // A számok, teendők és hírfolyam alapból a sajátjaim; a vezető a Teljes iroda nézetre válthat.
  const leads = scopeLeads(data.leads, viewer, scope);
  const notes = scopeNotes(data.notes, leads);
  const allLeads = data.leads;
  const counts = statusCounts(leads);
  const due = dueLeads(leads);
  // Ha ma nincs teendő, a legközelebbi nap teendőit mutatjuk előnézetben.
  const upcoming = due.length ? null : upcomingLeads(leads);
  const duePreview = (upcoming?.leads ?? due).slice(0, 6);
  const overdue = overdueCount(leads);
  const fresh = createdThisMonth(leads);
  const month = todayKey().slice(0, 7);
  const closedThisMonth = leads.filter(
    (lead) =>
      lead.status === "closed" && dateKey(lead.closedAt || lead.updatedAt).startsWith(month),
  ).length;
  const recent = leads.slice(0, 6);
  const activity = recentActivity(notes, leads, 7);
  // A csapat-összesítő a teljes irodát mutatja, a nézettől függetlenül.
  const owners = ownerSummaries(allLeads, team);
  const scopeLabel =
    scope === "all"
      ? "a teljes irodában"
      : scope === "self"
        ? "a saját nézetben"
        : `${team.find((member) => member.id === scope)?.name ?? "a kolléga"} nézetében`;
  const today = todayKey();

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Áttekintés</p>
          <h1>{greeting(viewer.id, viewer.name)}</h1>
          <p>{todayLabel()}</p>
        </div>
        <div className="row-wrap">
          <OwnerScopeSwitch viewer={viewer} team={team} colleagues={false} />
          <Link className="btn" to="/ugyfelek?due=1">
            <CalendarClock size={16} /> Esedékesek
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => setNewLeadOpen(true)}>
            <UserPlus size={16} /> Új ügyfél
          </button>
          <button type="button" className="btn" onClick={() => setCalendarOpen(true)}>
            <CalendarDays size={16} /> Naptár
          </button>
          <Link className="btn" to="/naptar?tab=namedays">
            <Gift size={16} /> Névnapok
          </Link>
        </div>
      </div>

      <section className="stats" aria-label="Összesítők">
        <Link className="card stat stat-link" to="/ugyfelek?status=active">
          <span className="stat-icon gold" aria-hidden="true">
            <Users size={21} />
          </span>
          <div>
            <strong>{counts.active}</strong>
            <span className="label">Aktív ügyfél</span>
            <small>
              Összesen {counts.all} ügyfél {scopeLabel}
            </small>
          </div>
        </Link>
        <Link className="card stat stat-link" to="/ugyfelek?due=1">
          <span className={overdue ? "stat-icon red" : "stat-icon blue"} aria-hidden="true">
            <CalendarClock size={21} />
          </span>
          <div>
            <strong>{counts.due}</strong>
            <span className="label">Esedékes utánkövetés</span>
            <small>{overdue ? `${overdue} lejárt határidő` : "Minden határidő rendben"}</small>
          </div>
        </Link>
        <Link className="card stat stat-link" to="/ugyfelek?new=month&sort=updated">
          <span className="stat-icon green" aria-hidden="true">
            <UserPlus size={21} />
          </span>
          <div>
            <strong>{fresh.length}</strong>
            <span className="label">Új ügyfél ebben a hónapban</span>
            <small>{monthLabel()}i adatok alapján</small>
          </div>
        </Link>
        <Link className="card stat stat-link" to="/ugyfelek?status=closed&sort=updated">
          <span className="stat-icon blue" aria-hidden="true">
            <CheckCircle2 size={21} />
          </span>
          <div>
            <strong>{counts.closed}</strong>
            <span className="label">Lezárt ügy</span>
            <small>Ebből {closedThisMonth} ebben a hónapban</small>
          </div>
        </Link>
      </section>

      <div className="dashboard-grid">
        <section className="card" aria-labelledby="teendok">
          <div className="card-head">
            <div>
              <h2 id="teendok">{upcoming ? "Következő teendők" : "Mai teendők"}</h2>
              <p className="muted">
                {upcoming
                  ? `Ma nincs esedékes teendő — előnézet: ${upcoming.date === tomorrowKey(today) ? "holnap" : shortDate(upcoming.date)}.`
                  : "Esedékes és lejárt utánkövetések, a legkorábbi határidővel elöl."}
              </p>
            </div>
            <Link className="btn btn-sm btn-ghost" to="/feladatok">
              Összes <ArrowRight size={15} />
            </Link>
          </div>
          <div className="card-pad">
            <PersonalTaskInbox compact />
          </div>
          {duePreview.length ? (
            <ul className="list">
              {duePreview.map((lead) => (
                <li key={lead.id} className="list-row">
                  <Link className="list-main" to={`/ugyfelek/${lead.id}`}>
                    <Avatar name={lead.name} />
                    <span className="grow">
                      <b>{lead.name}</b>
                      <small className="cell-sub truncate">
                        {lead.nextFollowUpNote || "Nincs megjegyzés a következő lépéshez"}
                      </small>
                    </span>
                    <span className={isOverdue(lead, today) ? "followup overdue" : "followup"}>
                      <CalendarClock size={14} />
                      {isOverdue(lead, today) ? "Lejárt: " : ""}
                      {shortDate(lead.nextFollowUpAt)}
                    </span>
                  </Link>
                  {lead.phone ? (
                    <a
                      className="btn btn-sm btn-ghost"
                      href={telHref(lead.phone)}
                      aria-label={`${lead.name} hívása`}
                    >
                      <Phone size={14} />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<CheckCircle2 size={22} className="muted" />}
              title="Nincs esedékes teendő"
            >
              Nincs nyitott utánkövetés sem a következő napokra.
            </EmptyState>
          )}
        </section>

        <section className="card" aria-labelledby="hirfolyam">
          <div className="card-head">
            <div>
              <h2 id="hirfolyam">Legutóbbi történések</h2>
              <p className="muted">Bejegyzések és események a látható ügyfeleknél.</p>
            </div>
          </div>
          {activity.length ? (
            <ul className="activity">
              {activity.map(({ note, lead }) => (
                <li key={note.id}>
                  <span className="activity-dot" aria-hidden="true" />
                  <div className="activity-body">
                    <div className="activity-top">
                      {lead ? (
                        <Link className="activity-lead" to={`/ugyfelek/${lead.id}`}>
                          {lead.name}
                        </Link>
                      ) : (
                        <span className="activity-lead">Ismeretlen ügyfél</span>
                      )}
                      <time className="activity-time" dateTime={note.createdAt}>
                        {dateTime(note.createdAt)}
                      </time>
                    </div>
                    <p className="activity-text">{note.body}</p>
                    <div className="activity-meta">
                      <span className="chip chip-neutral">{noteKindLabel(note.kind)}</span>
                      <span className="muted">{note.actorName}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<ClipboardList size={22} className="muted" />}
              title="Még nincs bejegyzés"
            >
              Az első ügyfél rögzítése után itt jelennek meg a történések.
            </EmptyState>
          )}
        </section>
      </div>

      {viewer.canViewAll && owners.length ? (
        <section className="stack" aria-labelledby="csapat">
          <div className="section-head">
            <div>
              <h2 id="csapat">Csapat</h2>
              <p className="muted">Kattints egy kollégára, hogy csak az ő ügyfeleit lásd.</p>
            </div>
            <Link className="btn btn-sm" to="/munkatarsak">
              Munkatársak
            </Link>
          </div>
          <div className="team-grid">
            {owners.map((owner) => (
              <Link
                key={owner.id}
                className="team-card card"
                to={`/ugyfelek?owner=${encodeURIComponent(owner.id)}`}
              >
                <div className="team-card-head">
                  <Avatar name={owner.name} src={owner.avatarUrl} size="lg" />
                  <div className="grow">
                    <b>{owner.name}</b>
                    <small>{owner.role === "admin" ? "Adminisztrátor" : "Értékesítő"}</small>
                  </div>
                  <ArrowRight size={16} className="team-card-arrow" />
                </div>
                <dl className="mini-stats">
                  {(
                    [
                      ["aktív", owner.active, "gold"],
                      ["esedékes", owner.due, "red"],
                      ["megtekintés", owner.viewing, "blue"],
                      ["lezárt", owner.closed, "green"],
                    ] as const
                  ).map(([label, value, tone]) => (
                    <div key={label} className={`mini ${tone}`} data-zero={value === 0}>
                      <dd>{value}</dd>
                      <dt>{label}</dt>
                    </div>
                  ))}
                </dl>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="stack" aria-labelledby="legutobbi">
        <div className="section-head">
          <div>
            <h2 id="legutobbi">Legutóbb frissült ügyfelek</h2>
            <p className="muted">A legutóbb módosított {recent.length} ügyfél.</p>
          </div>
          <Link className="btn btn-sm" to="/ugyfelek">
            Összes ügyfél <ArrowRight size={15} />
          </Link>
          <Link className="btn btn-sm" to="/partnerek">
            <Handshake size={15} /> Partnerek <ArrowRight size={15} />
          </Link>
        </div>
        <div className="card">
          <LeadsTable
            leads={recent}
            showOwner={viewer.canViewAll}
            compact
            emptyTitle="Még nincs ügyfél"
            emptyHint="Az ügyfelek itt jelennek meg, amint rögzítésre kerülnek."
          />
        </div>
      </section>

      <p className="dashboard-foot muted">
        <Sparkles size={14} aria-hidden="true" /> Az irányítópult alapból a saját ügyfeleidből és
        teendőidből számol. {viewer.canViewAll ? "A Teljes iroda gombbal mindenkiét láthatod." : ""}
      </p>
      {calendarOpen ? <QuickCalendarDialog onClose={() => setCalendarOpen(false)} /> : null}
      {newLeadOpen ? <NewLeadDialog open onClose={() => setNewLeadOpen(false)} /> : null}
    </>
  );
}
