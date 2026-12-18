import {
  budapestCandidates,
  googleCalendarUrl,
  smsUrl,
  viewingEventDetails,
  viewingTime,
} from "@crm/domain";
import { CalendarPlus, Check, ClipboardCopy, MessageSquare, Pencil, Phone, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useViewingAction, useViewings, viewingIcsUrl } from "../api/modules";
import type { Lead, Viewing } from "../api/types";
import { useDirty } from "../lib/use-dirty";
import { AddToCalendar } from "./AddToCalendar";
import { Modal, ModalCancel } from "./Modal";
import { EmptyState } from "./PageState";
import { useToast } from "./Toast";

export const STATUS_LABEL: Record<string, string> = {
  pending: "Egyeztetve",
  cancelled: "Lemondva",
  completed: "Megtörtént",
  no_show: "Nem jelent meg",
};
export const STATUS_TONE: Record<string, string> = {
  pending: "chip chip-gold",
  cancelled: "chip chip-neutral",
  completed: "chip chip-ok",
  no_show: "chip chip-warn",
};
const EVENT_LABEL: Record<string, string> = {
  prepared: "előkészítve",
  messages_open_requested: "üzenetek megnyitva",
  text_copied: "szöveg másolva",
  marked_sent: "elküldve",
  skipped: "kihagyva",
};
const SMS_KIND_LABEL: Record<string, string> = {
  confirmation: "Visszaigazoló SMS",
  reminder: "Emlékeztető SMS",
};

const pad = (value: number) => String(value).padStart(2, "0");
const localInput = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

function defaultStart(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(10, 0, 0, 0);
  return localInput(date);
}

const smsPlatform = () => (/iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "other");

/** A megtekintés hivatkozása a választott naptárhoz (Google: előtöltött esemény, Apple: inline ICS). */
export const viewingCalendarLink = (viewing: Viewing) => (target: "google" | "apple") =>
  target === "google"
    ? googleCalendarUrl(viewingEventDetails(viewing))
    : viewingIcsUrl(viewing.lead_id, viewing.id);

/** Megtekintések és SMS-emlékeztetők az ügyfélkartonon. */
/**
 * A kartonról indított megtekintés (gyorsgomb vagy egy párosított ingatlan gombja): a `nonce`
 * változása nyitja az ablakot; `matchId` nélkül szabad választású ingatlannal.
 */
export interface ViewingRequest {
  matchId?: number;
  nonce: number;
}

export function ViewingsSection({
  lead,
  request,
}: {
  lead: Lead;
  request?: ViewingRequest | null;
}) {
  const { data, isLoading, error } = useViewings(lead.id);
  const action = useViewingAction();
  const toast = useToast();
  const [dialog, setDialog] = useState<
    { mode: "create"; matchId?: number } | { mode: "edit"; viewing: Viewing } | null
  >(null);
  // Egy párosított ingatlan „Megtekintés” gombja: új megtekintés az ingatlannal előtöltve.
  const requestNonce = request?.nonce;
  // biome-ignore lint/correctness/useExhaustiveDependencies: csak az új kérés (nonce) nyitja az ablakot
  useEffect(() => {
    if (request) setDialog({ mode: "create", matchId: request.matchId });
  }, [requestNonce]);
  const [sms, setSms] = useState<{
    kind: string;
    text: string;
    phone: string;
    viewing: Viewing;
  } | null>(null);

  const fail = (cause: unknown) =>
    toast(cause instanceof Error ? cause.message : "A művelet nem sikerült.", "error");

  const markSent = () => {
    if (!sms) return;
    action.mutate(
      {
        action: "marked_sent",
        kind: sms.kind,
        viewingId: sms.viewing.id,
        revision: sms.viewing.revision,
      },
      {
        onSuccess: () => {
          toast("Az SMS elküldöttnek jelölve.");
          setSms(null);
        },
        onError: fail,
      },
    );
  };

  const skip = () => {
    if (!sms) return;
    action.mutate(
      {
        action: "skip",
        kind: sms.kind,
        viewingId: sms.viewing.id,
        revision: sms.viewing.revision,
      },
      {
        onSuccess: () => {
          toast("Az emlékeztető kihagyva.");
          setSms(null);
        },
        onError: fail,
      },
    );
  };

  const prepare = (viewing: Viewing, kind: "confirmation" | "reminder") => {
    action.mutate(
      { action: "prepare", kind, viewingId: viewing.id, revision: viewing.revision },
      {
        onSuccess: (result) => {
          if (result.sms) setSms({ ...result.sms, viewing });
        },
        onError: fail,
      },
    );
  };

  const terminate = (viewing: Viewing, next: "cancelled" | "completed" | "no_show") => {
    action.mutate(
      { action: next, viewingId: viewing.id, revision: viewing.revision },
      {
        onSuccess: () => toast(`A megtekintés állapota: ${STATUS_LABEL[next]}.`),
        onError: fail,
      },
    );
  };

  const copy = async () => {
    if (!sms) return;
    try {
      await navigator.clipboard.writeText(sms.text);
      toast("Az SMS szövege a vágólapon.");
      action.mutate({
        action: "text_copied",
        kind: sms.kind,
        viewingId: sms.viewing.id,
        revision: sms.viewing.revision,
      });
    } catch {
      toast("A másolás nem sikerült. Jelöld ki kézzel a szöveget.", "error");
    }
  };

  return (
    <section className="card" aria-labelledby="megtekintesek">
      <div className="card-head">
        <div>
          <p className="eyebrow">Megtekintések</p>
          <h2 id="megtekintesek">Időpontok és SMS-ek</h2>
          <p className="muted">Időpontok, SMS-visszaigazolás és emlékeztetők.</p>
        </div>
        {!error ? (
          <button
            type="button"
            className="btn btn-sm"
            disabled={lead.status === "closed"}
            onClick={() => setDialog({ mode: "create" })}
          >
            <CalendarPlus size={14} /> Új megtekintés
          </button>
        ) : null}
      </div>

      {isLoading ? <p className="muted card-pad">Megtekintések betöltése…</p> : null}

      {error ? (
        <div className="card-pad">
          <p className="notice notice-warn">
            {error instanceof Error ? error.message : "A megtekintés-SMS modul most nem érhető el."}
          </p>
        </div>
      ) : null}

      {data ? (
        data.viewings.length ? (
          <ul className="viewing-list">
            {data.viewings.map((viewing) => {
              const { date, time } = viewingTime(viewing.start_at);
              const reminderDue = Date.parse(viewing.remind_at) <= Date.now();
              const stages = new Map<string, Set<string>>();
              for (const event of viewing.events) {
                const set = stages.get(event.sms_kind) ?? new Set<string>();
                set.add(event.event);
                stages.set(event.sms_kind, set);
              }
              const sentConfirmation = stages.get("confirmation")?.has("marked_sent");
              return (
                <li key={viewing.id} className="viewing">
                  <div className="viewing-when">
                    <b>{time}</b>
                    <small>{date}</small>
                  </div>
                  <div className="grow">
                    <div className="row-wrap">
                      <b>{viewing.property}</b>
                      <span className={STATUS_TONE[viewing.status] ?? "chip chip-neutral"}>
                        {STATUS_LABEL[viewing.status] ?? viewing.status}
                      </span>
                    </div>
                    <p className="cell-sub">
                      {viewing.location}
                      {viewing.recipient_phone ? ` · ${viewing.recipient_phone}` : ""}
                    </p>
                    {viewing.events.length ? (
                      <div className="row-wrap event-chips">
                        {[...stages].map(([kind, events]) => (
                          <span key={kind} className="chip chip-neutral">
                            {SMS_KIND_LABEL[kind] ?? kind}:{" "}
                            {[...events].map((event) => EVENT_LABEL[event] ?? event).join(", ")}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="viewing-actions">
                    {viewing.status === "pending" ? (
                      <>
                        {!sentConfirmation ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={action.isPending}
                            onClick={() => prepare(viewing, "confirmation")}
                          >
                            <MessageSquare size={14} /> Visszaigazoló SMS
                          </button>
                        ) : null}
                        {reminderDue ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={action.isPending}
                            onClick={() => prepare(viewing, "reminder")}
                          >
                            <Phone size={14} /> Emlékeztető
                          </button>
                        ) : null}
                        <AddToCalendar small resolve={viewingCalendarLink(viewing)} />
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setDialog({ mode: "edit", viewing })}
                        >
                          <Pencil size={14} /> Módosítás
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={action.isPending}
                          onClick={() => terminate(viewing, "cancelled")}
                        >
                          <X size={14} /> Lemondás
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={action.isPending}
                          onClick={() => terminate(viewing, "completed")}
                        >
                          <Check size={14} /> Megtörtént
                        </button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<CalendarPlus size={22} className="muted" />}
            title="Még nincs megtekintés"
          >
            Rögzítsd az első időpontot; a visszaigazoló SMS és a naptárfájl innen indítható.
          </EmptyState>
        )
      ) : null}

      {dialog ? (
        <ViewingDialog
          lead={lead}
          matches={data?.matches ?? []}
          viewing={dialog.mode === "edit" ? dialog.viewing : undefined}
          initialMatchId={dialog.mode === "create" ? dialog.matchId : undefined}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {sms ? (
        <Modal
          open
          title={SMS_KIND_LABEL[sms.kind] ?? "SMS"}
          onClose={() => setSms(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setSms(null)}>
                Bezárás
              </button>
              {sms.kind === "reminder" ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={action.isPending}
                  onClick={skip}
                >
                  Nem küldök SMS-t
                </button>
              ) : null}
              <a className="btn" href={smsUrl(sms.phone, sms.text, smsPlatform())}>
                <Phone size={15} /> SMS megnyitása
              </a>
              <button
                type="button"
                className="btn btn-primary"
                disabled={action.isPending}
                onClick={markSent}
              >
                <Check size={15} /> Elküldve
              </button>
            </>
          }
        >
          <div className="stack">
            <p className="muted">
              Címzett: <b>{sms.phone}</b> · {sms.viewing.customer_name}
            </p>
            <label className="field">
              <span className="field-label">SMS szövege</span>
              <textarea
                className="textarea sms-text"
                value={sms.text}
                rows={7}
                aria-describedby="viewing-sms-text-hint"
                onChange={(event) => {
                  const text = event.target.value;
                  setSms((current) => (current ? { ...current, text } : null));
                }}
              />
            </label>
            <p id="viewing-sms-text-hint" className="field-hint">
              A szöveget átírhatod, Enterrel új sort kezdhetsz. Másoláskor és az SMS megnyitásakor a
              szerkesztett szöveg kerül át.
            </p>
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" onClick={copy}>
                <ClipboardCopy size={14} /> Szöveg másolása
              </button>
              <span className="field-hint">
                A telefonos üzenetküldés a készülék saját SMS-alkalmazásában történik.
              </span>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

type Occurrence = "" | "earlier" | "later";

/** Az óraátállítás miatti kétszer előforduló, vagy nem létező helyi időpontok (Europe/Budapest). */
function localTimeCandidates(local: string): string[] {
  try {
    return budapestCandidates(local);
  } catch {
    return []; // érvénytelen dátum: a kötelező ellenőrzés külön jelzi
  }
}

/** Megtekintés rögzítése / módosítása; a párosított ingatlanokat az ügyfél megtekintés-listája adja. */
export function LeadViewingDialog({
  lead,
  viewing,
  initialStart,
  onClose,
}: {
  lead: Lead;
  viewing?: Viewing;
  initialStart?: string;
  onClose: () => void;
}) {
  const { data, isLoading } = useViewings(lead.id);
  if (isLoading) return null;
  return (
    <ViewingDialog
      lead={lead}
      matches={data?.matches ?? []}
      viewing={viewing}
      initialStart={initialStart}
      onClose={onClose}
    />
  );
}

function ViewingDialog({
  lead,
  matches,
  viewing,
  initialMatchId,
  initialStart,
  onClose,
}: {
  lead: Lead;
  matches: { id: number; title: string; location: string }[];
  viewing?: Viewing;
  /** Új megtekintésnél ezzel a párosított ingatlannal indul az ablak. */
  initialMatchId?: number;
  /** Új megtekintésnél a Naptár rácsán kattintott időpont. */
  initialStart?: string;
  onClose: () => void;
}) {
  const initialMatch = matches.find((match) => match.id === initialMatchId);
  const action = useViewingAction();
  const toast = useToast();
  const [matchId, setMatchId] = useState(
    viewing?.match_id ? String(viewing.match_id) : initialMatch ? String(initialMatch.id) : "",
  );
  const [property, setProperty] = useState(viewing?.property ?? initialMatch?.title ?? "");
  const [localStart, setLocalStart] = useState(
    viewing?.local_start ?? initialStart ?? defaultStart(),
  );
  const [location, setLocation] = useState(viewing?.location ?? initialMatch?.location ?? "");
  const [phone, setPhone] = useState(viewing?.recipient_phone || lead.phone);
  // Óraátállításkor ugyanaz a helyi idő kétszer fordul elő: szerkesztéskor a mentett példányból következik.
  const [occurrence, setOccurrence] = useState<Occurrence>(() => {
    const candidates = viewing ? localTimeCandidates(viewing.local_start) : [];
    return candidates.length === 2
      ? candidates[0] === viewing?.start_at
        ? "earlier"
        : "later"
      : "";
  });
  const { dirty } = useDirty({ matchId, property, localStart, location, phone, occurrence });
  const candidates = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localStart)
    ? localTimeCandidates(localStart)
    : [];
  const ambiguous = candidates.length === 2;
  const nonexistent =
    candidates.length === 0 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localStart) && !!localStart;

  const submit = () => {
    if (!localStart || !location.trim()) {
      toast("Az időpont és a helyszín megadása kötelező.", "error");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localStart)) {
      toast("Adj meg érvényes időpontot.", "error");
      return;
    }
    if (ambiguous && !occurrence) {
      toast(
        "Ez az időpont kétszer fordul elő. Válaszd az első vagy második előfordulást.",
        "error",
      );
      return;
    }
    const selected = matchId ? Number(matchId) : null;
    const chosen = matches.find((match) => match.id === selected);
    const body: Record<string, unknown> = {
      localStart,
      occurrence: ambiguous ? occurrence : "",
      matchId: selected,
      phone,
      location: location.trim(),
      property: chosen?.title || property.trim() || lead.name,
    };
    if (viewing) {
      body.action = "update";
      body.viewingId = viewing.id;
      body.revision = viewing.revision;
    } else {
      body.action = "create";
      body.requestId = crypto.randomUUID();
      body.leadId = lead.id;
    }
    action.mutate(body, {
      onSuccess: () => {
        toast(viewing ? "A megtekintés módosítva." : "A megtekintés rögzítve.");
        onClose();
      },
      onError: (error) =>
        toast(error instanceof Error ? error.message : "A mentés nem sikerült.", "error"),
    });
  };

  return (
    <Modal
      open
      title={viewing ? "Megtekintés módosítása" : "Új megtekintés rögzítése"}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button
            type="button"
            className="btn btn-primary"
            disabled={action.isPending}
            onClick={submit}
          >
            {viewing ? "Módosítás" : "Rögzítés"}
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="field-label">Párosított ingatlan</span>
          <select
            className="select"
            value={matchId}
            onChange={(event) => {
              const value = event.target.value;
              setMatchId(value);
              const match = matches.find((item) => String(item.id) === value);
              if (match) {
                setProperty(match.title);
                if (!location) setLocation(match.location);
              }
            }}
          >
            <option value="">Szabad szöveges megtekintés</option>
            {matches.map((match) => (
              <option key={match.id} value={match.id}>
                {match.title}
              </option>
            ))}
          </select>
        </label>
        {!matchId ? (
          <label className="field">
            <span className="field-label">Ingatlan megnevezése</span>
            <input
              className="input"
              value={property}
              onChange={(event) => setProperty(event.target.value)}
              placeholder="Például: Belvárosi lakás"
            />
          </label>
        ) : null}
        <label className="field">
          <span className="field-label">Időpont *</span>
          <input
            className="input"
            type="datetime-local"
            value={localStart}
            step={900}
            onChange={(event) => setLocalStart(event.target.value)}
          />
          <span className="field-hint">Negyedórára állítsd; a kezdés a jövőben legyen.</span>
        </label>
        <label className="field">
          <span className="field-label">Óraátállításkor ismétlődő időpont</span>
          <select
            className="select"
            value={occurrence}
            onChange={(event) => setOccurrence(event.target.value as Occurrence)}
          >
            <option value="">Automatikus – ha egyértelmű</option>
            <option value="earlier">Első előfordulás (nyári idő)</option>
            <option value="later">Második előfordulás (téli idő)</option>
          </select>
          {ambiguous && !occurrence ? (
            <span className="field-hint">
              Ez az időpont az óraátállítás miatt kétszer fordul elő: válaszd ki, melyikre gondolsz.
            </span>
          ) : null}
          {nonexistent ? (
            <span className="field-hint">
              Ez az időpont az óraátállítás miatt nem létezik Budapesten: válassz másikat.
            </span>
          ) : null}
        </label>
        <label className="field">
          <span className="field-label">Helyszín *</span>
          <input
            className="input"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="Utca, házszám, megközelítés"
          />
        </label>
        <label className="field">
          <span className="field-label">Telefonszám az SMS-hez</span>
          <input
            className="input"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+36301234567"
          />
        </label>
        <p className="field-hint">
          A visszaigazoló SMS előkészítése a rögzítés után azonnal elindítható. Az emlékeztető két
          órával a megtekintés előtt válik elérhetővé.
        </p>
      </div>
    </Modal>
  );
}
