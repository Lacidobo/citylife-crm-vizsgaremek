import {
  Activity as ActivityIcon,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  LogIn,
  ShieldAlert,
  Timer,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ApiError } from "../api/client";
import {
  type AuditFilters,
  type AuditKind,
  downloadAuditCsv,
  useAuditCapabilities,
  useAuditReport,
} from "../api/modules";
import type {
  AuditActivityReport,
  AuditActivityRow,
  AuditEventReport,
  AuditEventRow,
  AuditLoginReport,
  AuditLoginRow,
} from "../api/types";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { useToast } from "../components/Toast";
import { dateTime, shortDate, todayKey } from "../lib/format";

const KIND_LABEL: Record<AuditKind, string> = {
  activity: "Aktivitás",
  logins: "Belépések",
  events: "Tevékenységnapló",
};

const KIND_ICON: Record<AuditKind, ReactNode> = {
  activity: <Timer size={16} />,
  logins: <LogIn size={16} />,
  events: <ActivityIcon size={16} />,
};

const MODE_LABEL: Record<string, string> = {
  day: "Napi bontás",
  week: "Heti bontás",
  month: "Havi bontás",
};

/** Műszakidő `2 ó 14 p` alakban. */
function duration(seconds: number): string {
  if (!seconds) return "–";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (!hours) return `${minutes} p`;
  return minutes ? `${hours} ó ${minutes} p` : `${hours} ó`;
}

const periodLabel = (period: string, mode: string): string => {
  if (mode === "month") {
    const [year, month] = period.split("-");
    return `${year}. ${new Intl.DateTimeFormat("hu-HU", { month: "long" }).format(
      new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
    )}`;
  }
  if (mode === "week") return `Hét: ${shortDate(period)}`;
  return shortDate(period);
};

function clock(ms: number | null | undefined): string {
  if (!ms) return "–";
  return new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

/** Audit: csak a főnök látja; aktivitás, belépések és tevékenységnapló CSV-exporttal. */
export function Audit() {
  const capabilities = useAuditCapabilities();
  const toast = useToast();
  const [kind, setKind] = useState<AuditKind>("activity");
  const [mode, setMode] = useState<"day" | "week" | "month">("day");
  const [from, setFrom] = useState(() => todayKey());
  const [to, setTo] = useState(() => todayKey());
  const [userId, setUserId] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);

  const menus = capabilities.data?.menus ?? [];
  const activeKind = menus.includes(kind) ? kind : (menus[0] ?? "activity");
  const filters = useMemo<AuditFilters>(
    () => ({ from, to, userId, mode, ...(cursor ? { cursor } : {}) }),
    [from, to, userId, mode, cursor],
  );
  const report = useAuditReport(activeKind, filters, menus.length > 0);
  const [exporting, setExporting] = useState(false);

  if (capabilities.isLoading) return <LoadingPage label="Audit betöltése…" />;
  if (capabilities.error) {
    if (capabilities.error instanceof ApiError && capabilities.error.status === 403) {
      return (
        <div className="page">
          <div className="card card-pad error-state">
            <span className="stat-icon gold" aria-hidden="true">
              <ShieldAlert size={22} />
            </span>
            <div>
              <h1>Audit</h1>
              <p className="muted">
                Az auditriportokat csak a cég vezetője tekintheti meg. Ha szerinted ez hiba, jelezd
                az adminisztrátornak.
              </p>
            </div>
          </div>
        </div>
      );
    }
    return <ErrorPanel error={capabilities.error} onRetry={() => capabilities.refetch()} />;
  }

  if (!menus.length) {
    return (
      <div className="page">
        <EmptyState
          icon={<BarChart3 size={24} className="muted" />}
          title="A mérés nincs bekapcsolva"
        >
          Az aktivitás-, belépés- és tevékenységmérés a szerver beállításaiban kapcsolható be.
        </EmptyState>
      </div>
    );
  }

  const rows = (
    report.data as AuditActivityReport | AuditLoginReport | AuditEventReport | undefined
  )?.rows;
  const users = report.data?.users ?? [];
  const nextCursor =
    activeKind === "activity"
      ? null
      : ((report.data as AuditLoginReport | AuditEventReport | undefined)?.nextCursor ?? null);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadAuditCsv(activeKind, { ...filters, cursor: undefined });
      toast("A CSV-export elkészült.");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Az export nem sikerült.", "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Audit és aktivitás</h1>
          <p>Belépések, munkamenetek és ügyfél-szintű tevékenységek a vezetői riportokhoz.</p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn" disabled={exporting} onClick={exportCsv}>
            <Download size={16} /> {exporting ? "Exportálás…" : "CSV-export"}
          </button>
        </div>
      </div>

      <div className="card filter-card">
        <div className="filters">
          <fieldset className="segmented">
            <legend className="sr-only">Riport típusa</legend>
            {menus.map((menu) => (
              <button
                key={menu}
                type="button"
                aria-pressed={activeKind === menu}
                onClick={() => {
                  setKind(menu);
                  setCursor(null);
                }}
              >
                {KIND_ICON[menu]} {KIND_LABEL[menu]}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="filters">
          <label className="inline-field">
            <span>Mettől</span>
            <input
              className="input"
              type="date"
              value={from}
              max={to}
              onChange={(event) => {
                setFrom(event.target.value);
                setCursor(null);
              }}
            />
          </label>
          <label className="inline-field">
            <span>Meddig</span>
            <input
              className="input"
              type="date"
              value={to}
              min={from}
              onChange={(event) => {
                setTo(event.target.value);
                setCursor(null);
              }}
            />
          </label>
          <label className="inline-field">
            <span>Kolléga</span>
            <select
              className="select"
              value={userId}
              onChange={(event) => {
                setUserId(event.target.value);
                setCursor(null);
              }}
            >
              <option value="">Mindenki</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>
          </label>
          {activeKind === "activity" ? (
            <label className="inline-field">
              <span>Bontás</span>
              <select
                className="select"
                value={mode}
                onChange={(event) => setMode(event.target.value as typeof mode)}
              >
                {Object.entries(MODE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {report.isLoading ? <p className="muted">Riport betöltése…</p> : null}
      {report.error ? (
        <p className="notice notice-warn">
          {report.error instanceof Error ? report.error.message : "A riport nem tölthető be."}
        </p>
      ) : null}

      {!report.isLoading && !report.error && rows && rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={KIND_ICON[activeKind]} title="Ebben az időszakban nincs rögzített adat">
            Válassz nagyobb időszakot, vagy másik kollégát.
          </EmptyState>
        </div>
      ) : null}

      {activeKind === "activity" && report.data ? (
        <ActivityTable report={report.data as AuditActivityReport} mode={mode} />
      ) : null}
      {activeKind === "logins" && report.data ? (
        <LoginTable report={report.data as AuditLoginReport} />
      ) : null}
      {activeKind === "events" && report.data ? (
        <EventTable report={report.data as AuditEventReport} />
      ) : null}

      {nextCursor ? (
        <div className="row-wrap">
          <button type="button" className="btn" disabled={!cursor} onClick={() => setCursor(null)}>
            <ChevronLeft size={15} /> Első oldal
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCursor(nextCursor)}>
            Következő oldal <ChevronRight size={15} />
          </button>
        </div>
      ) : null}

      <p className="field-hint">
        Az időpontok budapesti idő szerint jelennek meg. Az aktivitás a megnyitott és aktívan
        használt időt méri; a munkamenetek a bejelentkezés és a szívverések alapján állnak össze.
      </p>
    </>
  );
}

function ActivityTable({ report, mode }: { report: AuditActivityReport; mode: string }) {
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table table-stack">
          <thead>
            <tr>
              <th scope="col">Kolléga</th>
              <th scope="col">Időszak</th>
              <th scope="col">Első aktivitás</th>
              <th scope="col">Utolsó aktivitás</th>
              <th scope="col">Aktív idő</th>
              <th scope="col">Nyitott idő</th>
              <th scope="col">Munkamenet</th>
              <th scope="col">Eszköz</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row: AuditActivityRow) => (
              <tr key={`${row.userId}-${row.period}`}>
                <td data-label="Kolléga">
                  <b>{row.name}</b>
                  <small className="cell-sub">{row.userId}</small>
                </td>
                <td data-label="Időszak">{periodLabel(row.period, mode)}</td>
                <td data-label="Első aktivitás">{clock(row.firstActivity)}</td>
                <td data-label="Utolsó aktivitás">{clock(row.lastActivity)}</td>
                <td data-label="Aktív idő">{duration(row.activeSeconds)}</td>
                <td data-label="Nyitott idő">{duration(row.openSeconds)}</td>
                <td data-label="Munkamenet">{row.sessions || "–"}</td>
                <td data-label="Eszköz">{row.devices || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LoginTable({ report }: { report: AuditLoginReport }) {
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table table-stack">
          <thead>
            <tr>
              <th scope="col">Kolléga</th>
              <th scope="col">Nap</th>
              <th scope="col">Belépés</th>
              <th scope="col">Kilépés</th>
              <th scope="col">Utolsó aktivitás</th>
              <th scope="col">Eszköz</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row: AuditLoginRow) => (
              <tr key={row.id}>
                <td data-label="Kolléga">
                  <b>{row.user_name}</b>
                  <small className="cell-sub">{row.user_id}</small>
                </td>
                <td data-label="Nap">{shortDate(row.started_day)}</td>
                <td data-label="Belépés">{clock(row.started_at_ms)}</td>
                <td data-label="Kilépés">
                  {row.ended_at_ms ? (
                    clock(row.ended_at_ms)
                  ) : (
                    <span className="chip chip-ok">Nyitva</span>
                  )}
                </td>
                <td data-label="Utolsó aktivitás">{clock(row.last_activity_ms)}</td>
                <td data-label="Eszköz" className="truncate" title={row.device_id}>
                  {row.device_id ? `${row.device_id.slice(0, 12)}…` : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  lead_created: "Ügyfél létrehozva",
  lead_updated: "Ügyfél módosítva",
  lead_closed: "Ügyfél lezárva",
  lead_reopened: "Ügyfél újranyitva",
  note_created: "Bejegyzés",
  follow_up_set: "Utánkövetés",
  match_created: "Párosítás",
  match_updated: "Párosítás módosítva",
  assignment_changed: "Ügyfél átadva",
  viewing_created: "Megtekintés",
  viewing_updated: "Megtekintés módosítva",
  statement_finalized: "Nyilatkozat véglegesítve",
  commitment_finalized: "Foglaló okirat véglegesítve",
  fresh_property_created: "Fresh Meat ingatlan",
  fresh_pairing: "Fresh Meat párosítás",
};

function EventTable({ report }: { report: AuditEventReport }) {
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table table-stack">
          <thead>
            <tr>
              <th scope="col">Időpont</th>
              <th scope="col">Kolléga</th>
              <th scope="col">Művelet</th>
              <th scope="col">Érintett</th>
              <th scope="col">Összefoglaló</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row: AuditEventRow) => (
              <tr key={row.id}>
                <td data-label="Időpont">{dateTime(new Date(row.happened_at_ms).toISOString())}</td>
                <td data-label="Kolléga">
                  <b>{row.actor_name}</b>
                  <small className="cell-sub">{row.actor_id}</small>
                </td>
                <td data-label="Művelet">
                  {ACTION_LABEL[row.action_type] ?? row.label ?? row.action_type}
                  <small className="cell-sub">{row.action_type}</small>
                </td>
                <td data-label="Érintett">
                  {row.entity_type || "–"}
                  {row.entity_id ? <small className="cell-sub">#{row.entity_id}</small> : null}
                </td>
                <td data-label="Összefoglaló" className="truncate" title={row.summary}>
                  {row.summary || "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
