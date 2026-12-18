import { smsUrl } from "@crm/domain";
import {
  CalendarDays,
  Check,
  ClipboardCopy,
  Gift,
  MessageSquare,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCrm } from "../api/crm";
import {
  useCalendarSettings,
  useCalendarTemplateAction,
  useNamedayAction,
  useNamedaySettings,
  useNamedays,
} from "../api/modules";
import type { CalendarTemplate, NamedayEntry } from "../api/types";
import { CalendarBoard } from "../components/CalendarBoard";
import { Modal } from "../components/Modal";
import { OwnerScopeSwitch } from "../components/OwnerScopeSwitch";
import { EmptyState } from "../components/PageState";
import { useToast } from "../components/Toast";
import { dateTime } from "../lib/format";
import { scopeLeads, useOwnerScope } from "../lib/owner-scope";

type Tab = "calendar" | "templates" | "namedays";

const TABS: [Tab, string][] = [
  ["calendar", "Naptár"],
  ["templates", "Sablonok"],
  ["namedays", "Névnapok"],
];

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const REMINDERS: [number, string][] = [
  [0, "Induláskor"],
  [15, "15 perccel előtte"],
  [30, "30 perccel előtte"],
  [60, "1 órával előtte"],
  [120, "2 órával előtte"],
  [1440, "1 nappal előtte"],
];

const smsPlatform = () => (/iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "other");

export function CalendarPage() {
  const { data } = useCrm();
  const { scope } = useOwnerScope(data?.viewer.id ?? "");
  const [params, setParams] = useSearchParams();
  // A régi ?tab=viewings / ?tab=calendar hivatkozások a naptárrácsra érkeznek.
  const tab = TABS.find(([value]) => value === params.get("tab"))?.[0] ?? "calendar";
  if (!data) return null;

  const setTab = (next: Tab) => {
    const query = new URLSearchParams(params);
    if (next === "calendar") query.delete("tab");
    else query.set("tab", next);
    setParams(query, { replace: true });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Naptár</h1>
          <p>Megtekintések, visszahívások és saját irodafoglalások, budapesti idő szerint.</p>
        </div>
        <div className="row-wrap">
          <OwnerScopeSwitch viewer={data.viewer} team={data.team} />
          <fieldset className="segmented">
            <legend className="sr-only">Naptár részei</legend>
            {TABS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
      </div>

      {tab === "calendar" ? (
        <CalendarBoard leads={scopeLeads(data.leads, data.viewer, scope)} />
      ) : null}
      {tab === "templates" ? <Templates /> : null}
      {tab === "namedays" ? <Namedays /> : null}
    </>
  );
}

function Templates() {
  const { data, isLoading } = useCalendarSettings();
  const action = useCalendarTemplateAction();
  const toast = useToast();
  const [editor, setEditor] = useState<CalendarTemplate | "new" | null>(null);

  const remove = (template: CalendarTemplate) => {
    if (!window.confirm(`Törlöd a(z) „${template.name}” sablont?`)) return;
    action.mutate(
      { action: "delete", id: template.id },
      {
        onSuccess: () => toast("A sablon törölve."),
        onError: (error) =>
          toast(error instanceof Error ? error.message : "A törlés nem sikerült.", "error"),
      },
    );
  };

  return (
    <>
      <div className="row-wrap section-head">
        <div>
          <h2>Naptársablonok</h2>
          <p className="muted">A gyakran használt eseményszövegek és emlékeztetők.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setEditor("new")}>
          <Plus size={16} /> Új sablon
        </button>
      </div>

      {isLoading ? <p className="muted">Sablonok betöltése…</p> : null}

      <div className="card">
        {data?.templates.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Sablon</th>
                  <th scope="col">Szöveg</th>
                  <th scope="col">Időtartam</th>
                  <th scope="col">Emlékeztetők</th>
                  <th scope="col">Használat</th>
                  <th scope="col" aria-label="Műveletek" />
                </tr>
              </thead>
              <tbody>
                {data.templates.map((template) => (
                  <tr key={template.id}>
                    <td>
                      <b>{template.name}</b>
                      {template.builtin ? (
                        <span className="chip chip-neutral">Beépített</span>
                      ) : null}
                    </td>
                    <td className="truncate">{template.suffix}</td>
                    <td>{template.durationMinutes} perc</td>
                    <td>
                      {template.reminders
                        .map((value) => (value === 0 ? "induláskor" : `${value} perc`))
                        .join(" · ")}
                    </td>
                    <td>
                      {template.uses}
                      {template.lastUsed ? (
                        <small className="cell-sub">{dateTime(template.lastUsed)}</small>
                      ) : null}
                    </td>
                    <td>
                      {template.builtin ? (
                        <span className="muted">Nem szerkeszthető</span>
                      ) : (
                        <div className="row-wrap">
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setEditor(template)}
                          >
                            <Pencil size={14} /> Szerkesztés
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => remove(template)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<CalendarDays size={22} className="muted" />} title="Nincs sablon" />
        )}
      </div>

      {editor ? (
        <TemplateDialog
          template={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}

function TemplateDialog({
  template,
  onClose,
}: {
  template: CalendarTemplate | null;
  onClose: () => void;
}) {
  const action = useCalendarTemplateAction();
  const toast = useToast();
  const [name, setName] = useState(template?.name ?? "");
  const [suffix, setSuffix] = useState(template?.suffix ?? "");
  const [duration, setDuration] = useState(template?.durationMinutes ?? 30);
  const [reminders, setReminders] = useState<number[]>(template?.reminders ?? [60, 30]);

  const toggleReminder = (value: number) => {
    setReminders((prev) => {
      if (prev.includes(value)) return prev.filter((item) => item !== value);
      if (prev.length >= 2) return [value, prev[0] as number].sort((a, b) => b - a);
      return [...prev, value].sort((a, b) => b - a);
    });
  };

  const submit = () => {
    if (!name.trim() || !suffix.trim()) {
      toast("A sablon neve és szövege kötelező.", "error");
      return;
    }
    action.mutate(
      {
        action: "save",
        ...(template ? { id: template.id } : {}),
        name: name.trim(),
        suffix: suffix.trim(),
        durationMinutes: duration,
        reminders,
      },
      {
        onSuccess: () => {
          toast("A sablon elmentve.");
          onClose();
        },
        onError: (error) =>
          toast(error instanceof Error ? error.message : "A mentés nem sikerült.", "error"),
      },
    );
  };

  return (
    <Modal
      open
      narrow
      title={template ? "Sablon szerkesztése" : "Új naptársablon"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={action.isPending}
            onClick={submit}
          >
            Mentés
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="field-label">Név *</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Eseményszöveg *</span>
          <textarea
            className="textarea"
            value={suffix}
            onChange={(event) => setSuffix(event.target.value)}
            placeholder="Például: szerződéskötés az ügyféllel"
          />
        </label>
        <label className="field">
          <span className="field-label">Időtartam</span>
          <select
            className="select"
            value={duration}
            onChange={(event) => setDuration(Number(event.target.value))}
          >
            {DURATIONS.map((value) => (
              <option key={value} value={value}>
                {value} perc
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="field-label">Emlékeztetők (legfeljebb 2)</span>
          <div className="row-wrap">
            {REMINDERS.map(([value, label]) => (
              <label key={value} className="check">
                <input
                  type="checkbox"
                  checked={reminders.includes(value)}
                  onChange={() => toggleReminder(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Namedays() {
  const { data, isLoading, error } = useNamedays();
  const action = useNamedayAction();
  const toast = useToast();
  const [copied, setCopied] = useState<number | null>(null);
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFor, setSettingsFor] = useState<NamedayEntry | null>(null);
  const textOf = (entry: NamedayEntry) => texts[entry.id] ?? entry.text;

  const mark = (entry: NamedayEntry, undo = false) => {
    if (!data) return;
    action.mutate(
      { action: undo ? "undo" : "sent", leadId: entry.id, day: data.day },
      {
        onSuccess: () =>
          toast(undo ? "A jelölés visszavonva." : "A köszöntés elküldöttnek jelölve."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A művelet nem sikerült.", "error"),
      },
    );
  };

  const copy = async (entry: NamedayEntry) => {
    try {
      const text = textOf(entry).trim();
      if (!text) {
        toast("A köszöntés szövege nem lehet üres.", "error");
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(entry.id);
      toast("A köszöntés szövege a vágólapon.");
      setTimeout(() => setCopied(null), 2_000);
    } catch {
      toast("A másolás nem sikerült.", "error");
    }
  };

  if (isLoading) return <p className="muted">Névnapok betöltése…</p>;
  if (error) {
    return (
      <p className="notice notice-warn">
        {error instanceof Error ? error.message : "A névnapok most nem érhetők el."}
      </p>
    );
  }
  if (!data) return null;

  return (
    <div className="dashboard-grid">
      <section className="card" aria-labelledby="mai-nevnapok">
        <div className="card-head">
          <div>
            <h2 id="mai-nevnapok">Mai köszöntések</h2>
            <p className="muted">
              {data.todayNames.length
                ? `Ma van: ${data.todayNames.join(", ")}`
                : "Ma nincs a naptárban névnap."}
            </p>
          </div>
          <span className={data.pending ? "chip chip-warn" : "chip chip-ok"}>
            <Gift size={14} /> {data.pending} hátralévő
          </span>
        </div>
        {data.entries.length ? (
          <ul className="nameday-list">
            {data.entries.map((entry) => (
              <li key={entry.id} className={entry.sentAt ? "nameday done" : "nameday"}>
                <div className="grow">
                  <div className="row-wrap">
                    <b>{entry.name}</b>
                    <span className="chip chip-gold">{entry.greetingName}</span>
                    {entry.sentAt ? <span className="chip chip-ok">Köszöntve</span> : null}
                  </div>
                  <p className="cell-sub">{entry.phone || "Nincs telefonszám"}</p>
                  {editing === entry.id ? (
                    <textarea
                      className="textarea nameday-editor"
                      aria-label={`${entry.name} köszöntésének szövege`}
                      value={textOf(entry)}
                      onChange={(event) =>
                        setTexts((prev) => ({ ...prev, [entry.id]: event.target.value }))
                      }
                    />
                  ) : (
                    <p className="nameday-text">{textOf(entry).split("\n")[2]}</p>
                  )}
                </div>
                <div className="row-wrap">
                  <button type="button" className="btn btn-sm" onClick={() => copy(entry)}>
                    {copied === entry.id ? <Check size={14} /> : <ClipboardCopy size={14} />}{" "}
                    Másolás
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-pressed={editing === entry.id}
                    onClick={() => setEditing(editing === entry.id ? null : entry.id)}
                  >
                    <Pencil size={14} /> {editing === entry.id ? "Kész" : "Szöveg"}
                  </button>
                  {entry.recipient ? (
                    <a
                      className="btn btn-sm"
                      href={smsUrl(entry.recipient, textOf(entry), smsPlatform())}
                    >
                      <MessageSquare size={14} /> SMS
                    </a>
                  ) : null}
                  {entry.sentAt ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={action.isPending}
                      onClick={() => mark(entry, true)}
                    >
                      Visszavonás
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={action.isPending}
                      onClick={() => mark(entry)}
                    >
                      <Check size={14} /> Elküldve
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Gift size={22} className="muted" />}
            title="Ma nincs köszöntendő ügyfél"
          >
            A névnapokat a rendszer az ügyfelek keresztneve alapján számolja.
          </EmptyState>
        )}
      </section>

      <aside className="stack">
        <section className="card card-pad stack">
          <h2>Ellenőrzendő nevek</h2>
          {data.reviewEntries.length ? (
            <ul className="simple-list">
              {data.reviewEntries.map((entry) => (
                <li key={entry.id}>
                  <b>{entry.name}</b>
                  <span className="muted">{entry.reviewReason}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSettingsFor(entry)}
                  >
                    <Settings2 size={14} /> Pontosítás
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Minden ügyfélnév egyértelműen beazonosítható.</p>
          )}
        </section>
        <section className="card card-pad stack">
          <h2>Névnapbeállítások</h2>
          <p className="muted">
            Saját ügyfelenként kikapcsolható a köszöntés, megadható a megszólítás vagy kézi dátum.
          </p>
          <button type="button" className="btn btn-sm" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={14} /> Saját ügyfelek névnapbeállításai
          </button>
        </section>
        <div className="notice">
          <Gift size={18} />
          <div>
            <b>Napi lista</b>
            <p>
              A köszöntés csak a saját ügyfeleid közül jelenik meg. Az elküldés jelölése naponta
              egyszer lehetséges.
            </p>
          </div>
        </div>
      </aside>

      {settingsOpen ? (
        <NamedaySettingsDialog
          onClose={() => setSettingsOpen(false)}
          onEdit={(entry) => setSettingsFor(entry)}
        />
      ) : null}
      {settingsFor ? (
        <NamedayPreferenceDialog entry={settingsFor} onClose={() => setSettingsFor(null)} />
      ) : null}
    </div>
  );
}

/** A saját ügyfelek névnapi beállításainak listája, kereséssel. */
function NamedaySettingsDialog({
  onClose,
  onEdit,
}: {
  onClose: () => void;
  onEdit: (entry: NamedayEntry) => void;
}) {
  const { data, isLoading, error } = useNamedaySettings(true);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase("hu");
  const customers = (data?.customers ?? []).filter(
    (entry) => !needle || entry.name.toLocaleLowerCase("hu").includes(needle),
  );
  return (
    <Modal
      open
      wide
      title="Saját ügyfelek névnapbeállításai"
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Bezárás
        </button>
      }
    >
      <div className="stack">
        <input
          className="input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ügyfél keresése"
          aria-label="Ügyfél keresése"
        />
        {isLoading ? <p className="muted">Beállítások betöltése…</p> : null}
        {error ? (
          <p className="notice notice-warn">
            {error instanceof Error ? error.message : "A beállítások nem tölthetők be."}
          </p>
        ) : null}
        {customers.length ? (
          <ul className="simple-list nameday-settings">
            {customers.map((entry) => (
              <li key={entry.id}>
                <div className="grow">
                  <b>{entry.name}</b>
                  <span className="muted">
                    {!entry.enabled
                      ? "Köszöntés kikapcsolva"
                      : entry.reviewRequired
                        ? entry.reviewReason
                        : [
                            entry.greetingName,
                            entry.monthDay ? `névnap: ${entry.monthDay}` : "nincs névnap",
                            entry.manualOverride
                              ? "kézi dátum"
                              : entry.automatic
                                ? "automatikus"
                                : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                  </span>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => onEdit(entry)}>
                  <Pencil size={14} /> Beállítás
                </button>
              </li>
            ))}
          </ul>
        ) : !isLoading && !error ? (
          <p className="muted">Nincs a keresésnek megfelelő saját ügyfél.</p>
        ) : null}
      </div>
    </Modal>
  );
}

/** Egy ügyfél névnapi beállítása: bekapcsolás, keresztnév a köszöntéshez, kézi hónap–nap. */
function NamedayPreferenceDialog({ entry, onClose }: { entry: NamedayEntry; onClose: () => void }) {
  const action = useNamedayAction();
  const toast = useToast();
  const [enabled, setEnabled] = useState(entry.enabled);
  const [firstName, setFirstName] = useState(entry.automatic ? "" : entry.firstName);
  const [monthDay, setMonthDay] = useState(entry.manualOverride ? entry.monthDay : "");
  const [error, setError] = useState("");

  const save = () => {
    setError("");
    const day = monthDay.trim();
    if (day && !/^\d{2}-\d{2}$/.test(day)) {
      setError("A névnapot HH-NN formában add meg, például 06-24.");
      return;
    }
    action.mutate(
      {
        action: "preferences",
        leadId: entry.id,
        enabled,
        firstName: firstName.trim(),
        monthDay: day,
      },
      {
        onSuccess: () => {
          toast("A névnapbeállítás mentve.");
          onClose();
        },
        onError: (cause) =>
          setError(cause instanceof Error ? cause.message : "A névnapi művelet nem sikerült."),
      },
    );
  };

  return (
    <Modal
      open
      narrow
      title={`Névnapbeállítás – ${entry.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégsem
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={action.isPending}
            onClick={save}
          >
            Beállítások mentése
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="check">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Névnapi köszöntés engedélyezve
        </label>
        <label className="field">
          <span className="field-label">Keresztnév a köszöntéshez</span>
          <input
            className="input"
            list={`nameday-candidates-${entry.id}`}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            placeholder={entry.greetingName || "Például: Kati"}
          />
          <datalist id={`nameday-candidates-${entry.id}`}>
            {entry.reviewCandidates.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <span className="field-hint">
            Üresen az automatikus névfelismerés marad. Alapból az első fő névnapot használjuk.
          </span>
        </label>
        <label className="field">
          <span className="field-label">Névnap: HH-NN (üresen automatikus)</span>
          <input
            className="input"
            value={monthDay}
            onChange={(event) => setMonthDay(event.target.value)}
            placeholder="Például 06-24"
            inputMode="numeric"
          />
          {entry.dates.length ? (
            <span className="field-hint">Hivatalos névnapok: {entry.dates.join(", ")}</span>
          ) : null}
        </label>
        {entry.reviewRequired ? <p className="notice notice-warn">{entry.reviewReason}</p> : null}
        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
