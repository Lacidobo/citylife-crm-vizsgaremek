import {
  localMinute,
  namesOfDay,
  OFFICE_ROOMS,
  type OfficeBooking,
  officeTitle,
  personalWeeklyMeetings,
  viewingTime,
  type WorkItem,
} from "@crm/domain";
import {
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Pencil,
  Phone,
  Plus,
  X,
} from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useViewingAction, useViewingRange } from "../api/modules";
import { useOfficeBookings } from "../api/office-bookings";
import { usePartnerAction, usePersonalWork } from "../api/partners";
import type { Lead, Viewing } from "../api/types";
import {
  AGENDA_DAYS,
  addDays,
  type CalendarView,
  clock,
  dayLabel,
  days,
  isDay,
  layoutDay,
  step,
  today as todayOf,
  VIEWS,
  viewInstants,
  viewRange,
  viewTitle,
  WEEKDAYS,
  WEEKDAYS_SHORT,
  weekday,
} from "../lib/calendar-grid";
import { dateTime } from "../lib/format";
import { useCalendarSwipe } from "../lib/use-calendar-swipe";
import { AddToCalendar } from "./AddToCalendar";
import { Modal } from "./Modal";
import { OfficeBookingDialog } from "./OfficeBookingDialog";
import { EmptyState } from "./PageState";
import { QuickCalendarDialog } from "./QuickCalendarDialog";
import { useToast } from "./Toast";
import {
  LeadViewingDialog,
  STATUS_LABEL,
  STATUS_TONE,
  viewingCalendarLink,
} from "./ViewingsSection";
import { WorkDialog } from "./WorkItems";

/** Egy rácson megjelenő esemény: megtekintés (időponthoz kötött) vagy visszahívás (egész napos). */
type CalEvent =
  | {
      kind: "office";
      key: string;
      day: string;
      startMin: number;
      endMin: number;
      title: string;
      booking: OfficeBooking;
    }
  | {
      kind: "viewing";
      key: string;
      day: string;
      startMin: number;
      endMin: number;
      title: string;
      viewing: Viewing;
      lead?: Lead;
    }
  | { kind: "followup"; key: string; day: string; title: string; lead: Lead }
  | { kind: "task"; key: string; day: string; title: string; work: WorkItem }
  | {
      kind: "partner";
      key: string;
      day: string;
      title: string;
      startMin: number;
      endMin: number;
      work: WorkItem;
    }
  | {
      kind: "timed_task";
      key: string;
      day: string;
      title: string;
      startMin: number;
      endMin: number;
      work: WorkItem;
    };
const allDayEvent = (event: CalEvent): event is Extract<CalEvent, { kind: "followup" | "task" }> =>
  event.kind === "followup" || event.kind === "task";
const partnerClass = (event: CalEvent) =>
  event.kind === "partner" ||
  ((event.kind === "task" || event.kind === "timed_task") && event.work.partnerId !== null)
    ? " cal-partner"
    : "";

const HOUR_PX = 48;
const VIEW_KEY = "crm.calendarView";
const MONTH_CHIPS = 3;
const VIEWING_MINUTES = 60;

function storedView(): CalendarView {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (VIEWS.some(([value]) => value === saved)) return saved as CalendarView;
  } catch {
    // privát mód: eszköz szerinti alapérték
  }
  return typeof window !== "undefined" && window.matchMedia?.("(max-width: 720px)").matches
    ? "agenda"
    : "week";
}

/** A helyi időpont percben, a kattintott hely negyedórára kerekítve. */
const quarter = (minutes: number) =>
  Math.min(23 * 60 + 45, Math.max(0, Math.round(minutes / 15) * 15));

/**
 * A Naptár fő nézete: hónap, hét, nap és lista, a saját megtekintésekkel és az ügyfelek visszahívási
 * dátumaival. Üres időpontra kattintva új esemény, eseményre kattintva a részletek nyílnak.
 */
export function CalendarBoard({
  leads,
  officeMode = false,
  onOfficeCreate,
}: {
  leads: Lead[];
  officeMode?: boolean;
  onOfficeCreate?: (start: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const now = useNow();
  const today = todayOf(now);
  const view = (VIEWS.find(([value]) => value === params.get("view"))?.[0] ??
    (officeMode ? "week" : storedView())) as CalendarView;
  const anchor = isDay(params.get("date")) ? (params.get("date") as string) : today;
  const [showCancelled, setShowCancelled] = useState(false);
  const [showFollowUps, setShowFollowUps] = useState(true);
  const [showWeekends, setShowWeekends] = useState(false);
  const [selected, setSelected] = useState<CalEvent | null>(null);
  const [creating, setCreating] = useState<{ start: string } | null>(null);

  const navigate = (next: { view?: CalendarView; date?: string }) => {
    const query = new URLSearchParams(params);
    if (next.view) {
      query.set("view", next.view);
      try {
        localStorage.setItem(VIEW_KEY, next.view);
      } catch {
        // nem kritikus
      }
    }
    if (next.date) {
      if (next.date === today) query.delete("date");
      else query.set("date", next.date);
    }
    setParams(query, { replace: true });
  };

  const { from, to } = viewInstants(view, anchor);
  const range = useViewingRange(from, to, !officeMode);
  const personal = usePersonalWork(undefined, from, to, !officeMode);
  const office = useOfficeBookings(from, to, officeMode ? "all" : "mine");
  const leadById = useMemo(() => new Map(leads.map((lead) => [lead.id, lead])), [leads]);
  const { start, end } = viewRange(view, anchor);

  const events = useMemo(() => {
    const list: CalEvent[] = [];
    for (const viewing of officeMode ? [] : (range.data?.viewings ?? [])) {
      if (!showCancelled && viewing.status === "cancelled") continue;
      const [day, time] = viewing.local_start.split("T") as [string, string];
      const startMin = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
      list.push({
        kind: "viewing",
        key: `v${viewing.id}`,
        day,
        startMin,
        // A tárolt 30 perc a régi rendszer rögzített alapértéke; a naptárba (ICS/Google) egyórás esemény
        // kerül, ezért a rács is ennyit mutat, hogy a kettő egyezzen.
        endMin: Math.min(24 * 60, startMin + VIEWING_MINUTES),
        title: `${viewing.customer_name} – ${viewing.property}`,
        viewing,
        lead: leadById.get(viewing.lead_id),
      });
    }
    const bookings = office.data?.bookings ?? [];
    for (const booking of officeMode
      ? bookings
      : [...bookings, ...personalWeeklyMeetings(from, to)]) {
      if (!showCancelled && (booking.state === "cancelled" || booking.state === "declined"))
        continue;
      const startMin =
        Number(booking.localStart.slice(11, 13)) * 60 + Number(booking.localStart.slice(14, 16));
      const endMin =
        Number(booking.localEnd.slice(11, 13)) * 60 + Number(booking.localEnd.slice(14, 16));
      list.push({
        kind: "office",
        key: `o${booking.id}`,
        day: booking.localStart.slice(0, 10),
        startMin,
        endMin,
        title: booking.id.startsWith("weekly-") ? booking.topic : officeTitle(booking),
        booking,
      });
    }
    if (!officeMode) {
      for (const work of personal.data?.events ?? []) {
        if (!showCancelled && work.status !== "pending") continue;
        const last = localMinute(
          new Date(Date.parse(work.startAt) + work.duration * 60_000).toISOString(),
        );
        const firstDay = work.localStart.slice(0, 10),
          lastDay = last.slice(0, 10);
        for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
          if (day < start || day >= end) continue;
          const startMin =
            day === firstDay
              ? Number(work.localStart.slice(11, 13)) * 60 + Number(work.localStart.slice(14, 16))
              : 0;
          const endMin =
            day === lastDay ? Number(last.slice(11, 13)) * 60 + Number(last.slice(14, 16)) : 1440;
          if (endMin <= startMin) continue;
          list.push({
            kind: "partner",
            key: `pe${work.id}:${day}`,
            day,
            title: [work.partnerName, work.title].filter(Boolean).join(" · "),
            startMin,
            endMin,
            work,
          });
        }
      }
      for (const work of personal.data?.tasks ?? []) {
        if (work.status !== "open" || !work.dueDate || work.dueDate < start || work.dueDate >= end)
          continue;
        if (work.dueTime) {
          const startMin = Number(work.dueTime.slice(0, 2)) * 60 + Number(work.dueTime.slice(3, 5));
          // A deadline is a point in time; the short grid marker does not imply task duration.
          list.push({
            kind: "timed_task",
            key: `pt${work.id}`,
            day: work.dueDate,
            title: [work.partnerName, work.title].filter(Boolean).join(" · "),
            startMin,
            endMin: Math.min(1440, startMin + 30),
            work,
          });
          continue;
        }
        list.push({
          kind: "task",
          key: `pt${work.id}`,
          day: work.dueDate,
          title: [work.partnerName, work.title].filter(Boolean).join(" · "),
          work,
        });
      }
    }
    if (showFollowUps && !officeMode) {
      for (const lead of leads) {
        if (lead.status === "closed" || !lead.nextFollowUpAt) continue;
        const day = lead.nextFollowUpAt.slice(0, 10);
        if (day < start || day >= end) continue;
        list.push({ kind: "followup", key: `f${lead.id}`, day, title: lead.name, lead });
      }
    }
    return list;
  }, [
    range.data,
    personal.data,
    office.data,
    officeMode,
    leads,
    leadById,
    showCancelled,
    showFollowUps,
    from,
    to,
    start,
    end,
  ]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const event of events) map.set(event.day, [...(map.get(event.day) ?? []), event]);
    for (const list of map.values())
      list.sort((a, b) => {
        if (allDayEvent(a) && !allDayEvent(b)) return -1;
        if (allDayEvent(b) && !allDayEvent(a)) return 1;
        if (!allDayEvent(a) && !allDayEvent(b)) return a.startMin - b.startMin;
        return a.title.localeCompare(b.title, "hu");
      });
    return map;
  }, [events]);

  const weekDays = days(start, end).filter(
    (day) => view !== "week" || showWeekends || weekday(day) < 5,
  );
  // A 18 óra alapértelmezett zárás, nem foglalási korlát: az esti események teljesen látszanak.
  const weekEndHour = events.reduce(
    (hour, event) =>
      !allDayEvent(event) && weekDays.includes(event.day)
        ? Math.min(24, Math.max(hour, Math.ceil(event.endMin / 60)))
        : hour,
    18,
  );
  const weekendBookings = events.filter((event) => weekday(event.day) >= 5).length;

  const overdue = leads.filter(
    (lead) => lead.status !== "closed" && lead.nextFollowUpAt && lead.nextFollowUpAt < today,
  ).length;

  // Billentyűk: ←/→ léptetés, T = ma (szövegmezőben és nyitott ablaknál nem).
  const keys = useRef({ view, anchor, today, navigate });
  keys.current = { view, anchor, today, navigate };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest("input, textarea, select, [contenteditable], dialog, [role=dialog]") ||
        document.querySelector("dialog[open], [role=dialog]")
      )
        return;
      const current = keys.current;
      if (event.key === "ArrowLeft")
        current.navigate({ date: step(current.view, current.anchor, -1) });
      else if (event.key === "ArrowRight")
        current.navigate({ date: step(current.view, current.anchor, 1) });
      else if (event.key.toLowerCase() === "t") current.navigate({ date: current.today });
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const liveSelected =
    selected?.kind === "task" || selected?.kind === "partner" || selected?.kind === "timed_task"
      ? (events.find((e) => e.key === selected.key) ?? null)
      : selected;
  const open = (event: CalEvent) => setSelected(event);
  const create = (day: string, minutes = 9 * 60) => {
    const start = `${day}T${clock(quarter(minutes))}`;
    if (officeMode) onOfficeCreate?.(start);
    else setCreating({ start });
  };
  const swipe = useCalendarSwipe(
    (direction) => navigate({ date: step(view, anchor, direction) }),
    (officeMode && view !== "agenda") || view === "week",
  );

  return (
    <section
      className={`card cal${officeMode || view === "week" ? " cal-swipe" : ""}`}
      aria-label="Naptár"
      {...swipe}
    >
      <div className="cal-toolbar">
        <div className="cal-nav">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate({ date: today })}
            title="Ugrás a mai napra (T)"
          >
            Ma
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            aria-label="Előző időszak"
            title="Előző (←)"
            onClick={() => navigate({ date: step(view, anchor, -1) })}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            aria-label="Következő időszak"
            title="Következő (→)"
            onClick={() => navigate({ date: step(view, anchor, 1) })}
          >
            <ChevronRight size={16} />
          </button>
          <h2 className="cal-title" aria-live="polite">
            {viewTitle(view, anchor)}
          </h2>
        </div>
        <div className="cal-actions">
          <fieldset className="segmented">
            <legend className="sr-only">Nézet</legend>
            {VIEWS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => navigate({ view: value })}
              >
                {label}
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => create(view === "day" || anchor !== today ? anchor : addDays(today, 1))}
          >
            <Plus size={14} /> {officeMode ? "Új foglalás" : "Új esemény"}
          </button>
        </div>
      </div>

      <div className="cal-legend">
        <span className="cal-key cal-key-office-sofa">Kanapé</span>
        <span className="cal-key cal-key-office-meeting">Tárgyaló</span>
        <span className="cal-key cal-key-office-kitchen">Konyha</span>
        {view === "week" ? (
          <label className="check">
            <input
              type="checkbox"
              checked={showWeekends}
              onChange={(event) => setShowWeekends(event.target.checked)}
            />
            Hétvége is
            {weekendBookings ? (
              <span
                className="chip chip-neutral"
                title={officeMode ? "Hétvégi foglalások száma" : "Hétvégi események száma"}
              >
                {weekendBookings}
              </span>
            ) : null}
          </label>
        ) : null}
        {!officeMode ? (
          <>
            <span className="cal-key cal-key-viewing">Megtekintés</span>
            <span className="cal-key cal-key-partner">Partnerek</span>
            <label className="check">
              <input
                type="checkbox"
                checked={showFollowUps}
                onChange={(event) => setShowFollowUps(event.target.checked)}
              />
              <span className="cal-key cal-key-followup">Visszahívás</span>
            </label>
          </>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={showCancelled}
            onChange={(event) => setShowCancelled(event.target.checked)}
          />
          Lemondottak is
        </label>
        {overdue ? (
          <Link className="chip chip-warn" to="/ugyfelek">
            <CalendarClock size={13} /> {overdue} lejárt visszahívás
          </Link>
        ) : null}
        {range.isFetching || office.isFetching ? (
          <span className="muted cal-loading">Frissítés…</span>
        ) : null}
      </div>

      {!officeMode && personal.error ? (
        <p role="alert">
          A személyes feladatok és partneresemények nem tölthetők be. Próbáld újra később.
        </p>
      ) : null}
      {office.error ? (
        <p className="notice notice-warn cal-notice" role="alert">
          {office.error instanceof Error
            ? office.error.message
            : "Az irodafoglalások nem tölthetők be."}
        </p>
      ) : null}
      {!officeMode && range.error ? (
        <p className="notice notice-warn cal-notice">
          A megtekintések most nem tölthetők be (
          {range.error instanceof Error ? range.error.message : "ismeretlen hiba"}); a visszahívások
          látszanak.
        </p>
      ) : null}

      {view === "month" ? (
        <MonthView
          anchor={anchor}
          today={today}
          byDay={byDay}
          onOpen={open}
          onCreate={(day) => create(day)}
          onDay={(day) => navigate({ view: "day", date: day })}
        />
      ) : null}
      {view === "week" || view === "day" ? (
        <TimeGrid
          startHour={view === "week" ? 8 : 0}
          endHour={view === "week" ? weekEndHour : 24}
          dayList={weekDays}
          today={today}
          now={now}
          byDay={byDay}
          onOpen={open}
          onCreate={create}
          onDay={(day) => navigate({ view: "day", date: day })}
        />
      ) : null}
      {view === "agenda" ? (
        <AgendaView
          dayList={days(start, end)}
          today={today}
          byDay={byDay}
          onOpen={open}
          onCreate={(day) => create(day)}
        />
      ) : null}

      {liveSelected?.kind === "office" ? (
        liveSelected.booking.id.startsWith("weekly-") ? (
          <Modal open narrow title={liveSelected.booking.topic} onClose={() => setSelected(null)}>
            {officeMode ? (
              <p>
                Minden kedden 09:00–12:00 között a Kanapé nem foglalható. A Tárgyaló továbbra is
                foglalható.
              </p>
            ) : (
              <p>
                Minden kedden 10:00–12:00, magyar idő szerint. City-Life heti meeting minden ÜK
                számára.
              </p>
            )}
          </Modal>
        ) : (
          <OfficeBookingDialog id={liveSelected.booking.id} onClose={() => setSelected(null)} />
        )
      ) : liveSelected ? (
        <EventDialog event={liveSelected} leads={leadById} onClose={() => setSelected(null)} />
      ) : null}
      {creating ? (
        <CreateDialog start={creating.start} leads={leads} onClose={() => setCreating(null)} />
      ) : null}
    </section>
  );
}

/** Percenként frissülő „most” (a jelenlegi idő vonalához és a mai naphoz). */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function EventChip({ event, onOpen }: { event: CalEvent; onOpen: (event: CalEvent) => void }) {
  const cancelled =
    event.kind === "viewing"
      ? event.viewing.status !== "pending"
      : event.kind === "office" &&
        (event.booking.state === "cancelled" || event.booking.state === "declined");
  return (
    <button
      type="button"
      className={`cal-chip cal-${event.kind}${partnerClass(event)}${event.kind === "office" ? ` office-${event.booking.room}${event.booking.kitchen ? " office-kitchen" : ""}` : ""}${cancelled ? " is-done" : ""}`}
      onClick={(click) => {
        click.stopPropagation();
        onOpen(event);
      }}
      title={
        !allDayEvent(event)
          ? `${clock(event.startMin)} ${event.title}`
          : `${event.kind === "task" ? "Feladat" : "Visszahívás"}: ${event.title}`
      }
    >
      {!allDayEvent(event) ? <b>{clock(event.startMin)}</b> : <Phone size={11} />}
      {event.kind === "office" && event.booking.kitchen ? (
        <strong className="office-kitchen-label">KONYHA</strong>
      ) : null}
      <span>{event.title}</span>
    </button>
  );
}

function MonthView({
  anchor,
  today,
  byDay,
  onOpen,
  onCreate,
  onDay,
}: {
  anchor: string;
  today: string;
  byDay: Map<string, CalEvent[]>;
  onOpen: (event: CalEvent) => void;
  onCreate: (day: string) => void;
  onDay: (day: string) => void;
}) {
  const { start, end } = viewRange("month", anchor);
  const month = anchor.slice(0, 7);
  return (
    <div className="cal-month">
      {WEEKDAYS_SHORT.map((label) => (
        <div key={label} className="cal-month-head">
          {label}
        </div>
      ))}
      {days(start, end).map((day) => {
        const list = byDay.get(day) ?? [];
        const classes = [
          "cal-month-cell",
          day.slice(0, 7) !== month ? "is-outside" : "",
          day === today ? "is-today" : "",
          weekday(day) >= 5 ? "is-weekend" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: a napszám gombja és az „Új esemény” billentyűzettel is elérhető
          // biome-ignore lint/a11y/noStaticElementInteractions: üres helyre kattintás = új esemény (naptári konvenció)
          <div key={day} className={classes} onClick={() => onCreate(day)}>
            <button
              type="button"
              className="cal-daynum"
              aria-label={`${dayLabel(day)} – napi nézet`}
              onClick={(click) => {
                click.stopPropagation();
                onDay(day);
              }}
            >
              {Number(day.slice(8))}
            </button>
            {list.slice(0, MONTH_CHIPS).map((event) => (
              <EventChip key={event.key} event={event} onOpen={onOpen} />
            ))}
            {list.length > MONTH_CHIPS ? (
              <button
                type="button"
                className="cal-more"
                onClick={(click) => {
                  click.stopPropagation();
                  onDay(day);
                }}
              >
                +{list.length - MONTH_CHIPS} további
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function TimeGrid({
  startHour = 0,
  endHour = 24,
  dayList,
  today,
  now,
  byDay,
  onOpen,
  onCreate,
  onDay,
}: {
  startHour?: number;
  endHour?: number;
  dayList: string[];
  today: string;
  now: number;
  byDay: Map<string, CalEvent[]>;
  onOpen: (event: CalEvent) => void;
  onCreate: (day: string, minutes: number) => void;
  onDay: (day: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const startMinute = startHour * 60;
  const endMinute = endHour * 60;
  const hours = Array.from(
    { length: endHour - startHour + (endHour < 24 ? 1 : 0) },
    (_, i) => startHour + i,
  );
  const nowMin = (() => {
    const local = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Budapest",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now);
    return Number(local.slice(0, 2)) * 60 + Number(local.slice(3, 5));
  })();
  // Megnyitáskor a munkaidő elejére (vagy a mostani idő elé) görget.
  const first = dayList[0];
  // biome-ignore lint/correctness/useExhaustiveDependencies: csak időszakváltáskor görget
  useEffect(() => {
    const showsToday = dayList.includes(today);
    const target = showsToday ? Math.max(7 * 60, nowMin - 90) : 7 * 60;
    if (scroller.current)
      scroller.current.scrollTop = startHour ? 0 : (Math.min(target, 15 * 60) / 60) * HOUR_PX;
  }, [first, dayList.length, startHour]);

  const allDay = dayList.map((day) => (byDay.get(day) ?? []).filter(allDayEvent));
  const hasAllDay = allDay.some((list) => list.length);
  const columns = { "--cal-days": dayList.length } as CSSProperties;

  return (
    <div className="cal-grid" style={columns}>
      <div className="cal-grid-head">
        <div className="cal-gutter" />
        {dayList.map((day) => {
          const [, month, date] = day.split("-").map(Number) as [number, number, number];
          const names = dayList.length === 1 ? namesOfDay(month, date) : [];
          return (
            <button
              key={day}
              type="button"
              className={`cal-col-head${day === today ? " is-today" : ""}`}
              onClick={() => onDay(day)}
              aria-label={`${dayLabel(day)} – napi nézet`}
            >
              <span>{WEEKDAYS_SHORT[weekday(day)]}</span>
              <b>{date}</b>
              {names.length ? <small className="muted">Névnap: {names.join(", ")}</small> : null}
            </button>
          );
        })}
      </div>
      {hasAllDay ? (
        <div className="cal-allday">
          <div className="cal-gutter">egész nap</div>
          {allDay.map((list, index) => (
            <div key={dayList[index]} className="cal-allday-cell">
              {list.map((event) => (
                <EventChip key={event.key} event={event} onOpen={onOpen} />
              ))}
            </div>
          ))}
        </div>
      ) : null}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-body" style={{ height: (endHour - startHour) * HOUR_PX }}>
          <div className="cal-gutter cal-hours">
            {hours.map((hour) => (
              <span
                key={hour}
                style={{
                  top: (hour - startHour) * HOUR_PX,
                  transform:
                    hour === startHour
                      ? "none"
                      : hour === endHour
                        ? "translateY(-100%)"
                        : undefined,
                }}
              >
                {hour ? `${hour}:00` : ""}
              </span>
            ))}
          </div>
          {dayList.map((day) => {
            const timed = layoutDay(
              (byDay.get(day) ?? []).filter(
                (event): event is Exclude<CalEvent, { kind: "followup" | "task" }> =>
                  !allDayEvent(event) && event.startMin < endMinute && event.endMin > startMinute,
              ),
            );
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: az „Új esemény” gomb billentyűzettel is elérhető
              // biome-ignore lint/a11y/noStaticElementInteractions: üres időpontra kattintás = új esemény
              <div
                key={day}
                className={`cal-day-col${day === today ? " is-today" : ""}${weekday(day) >= 5 ? " is-weekend" : ""}`}
                onClick={(click) => {
                  const box = click.currentTarget.getBoundingClientRect();
                  const minutes = startMinute + ((click.clientY - box.top) / HOUR_PX) * 60 - 15;
                  onCreate(day, Math.max(startMinute, minutes));
                }}
              >
                {timed.map((event) => {
                  const cancelled =
                    event.kind === "viewing"
                      ? event.viewing.status !== "pending"
                      : event.kind === "office"
                        ? event.booking.state === "cancelled" || event.booking.state === "declined"
                        : event.work.status !== (event.kind === "timed_task" ? "open" : "pending");
                  const visibleStart = Math.max(event.startMin, startMinute);
                  const visibleEnd = Math.min(event.endMin, endMinute);
                  const style: CSSProperties = {
                    top: ((visibleStart - startMinute) / 60) * HOUR_PX,
                    height: Math.max(
                      startHour ? 2 : 22,
                      ((visibleEnd - visibleStart) / 60) * HOUR_PX - 2,
                    ),
                    left: `calc(${(event.column / event.columns) * 100}% + 2px)`,
                    width: `calc(${100 / event.columns}% - 4px)`,
                  };
                  return (
                    <button
                      key={event.key}
                      type="button"
                      className={`cal-event${event.kind === "timed_task" ? " cal-task-time" : ""}${partnerClass(event)}${event.kind === "office" ? ` office-${event.booking.room}${event.booking.state === "pending" ? " office-pending" : ""}${event.booking.kitchen ? " office-kitchen" : ""}` : ""}${cancelled ? " is-done" : ""}${event.endMin - event.startMin < 45 ? " is-short" : ""}`}
                      style={style}
                      onClick={(click) => {
                        click.stopPropagation();
                        onOpen(event);
                      }}
                    >
                      <b>
                        {event.endMin - event.startMin < 45
                          ? clock(event.startMin)
                          : `${clock(event.startMin)}–${clock(event.endMin)}`}
                      </b>
                      {event.kind === "office" && event.booking.kitchen ? (
                        <span className="office-kitchen-label">KONYHA</span>
                      ) : null}
                      <span>{event.title}</span>
                      {event.kind === "office" ? (
                        <small>
                          {OFFICE_ROOMS[event.booking.room]}
                          {event.booking.state === "pending" ? " · Visszajelzésre vár" : ""}
                        </small>
                      ) : event.kind === "partner" || event.kind === "timed_task" ? (
                        <small>{event.work.location}</small>
                      ) : event.viewing.location ? (
                        <small>{event.viewing.location}</small>
                      ) : null}
                    </button>
                  );
                })}
                {day === today && nowMin >= startMinute && nowMin < endMinute ? (
                  <div
                    className="cal-now"
                    style={{ top: ((nowMin - startMinute) / 60) * HOUR_PX }}
                    aria-hidden
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AgendaView({
  dayList,
  today,
  byDay,
  onOpen,
  onCreate,
}: {
  dayList: string[];
  today: string;
  byDay: Map<string, CalEvent[]>;
  onOpen: (event: CalEvent) => void;
  onCreate: (day: string) => void;
}) {
  const filled = dayList.filter((day) => byDay.get(day)?.length);
  if (!filled.length) {
    return (
      <EmptyState icon={<CalendarPlus size={22} className="muted" />} title="Nincs esemény">
        A következő {AGENDA_DAYS} napban nincs megtekintés vagy visszahívás.{" "}
        <button type="button" className="btn btn-sm" onClick={() => onCreate(dayList[0] ?? today)}>
          <Plus size={14} /> Új esemény
        </button>
      </EmptyState>
    );
  }
  return (
    <ol className="cal-agenda">
      {filled.map((day) => {
        const [, month, date] = day.split("-").map(Number) as [number, number, number];
        const names = namesOfDay(month, date);
        return (
          <li key={day} className={day === today ? "is-today" : ""}>
            <div className="cal-agenda-day">
              <b>{day === today ? "Ma" : day === addDays(today, 1) ? "Holnap" : dayLabel(day)}</b>
              {day === today || day === addDays(today, 1) ? (
                <span className="muted">{dayLabel(day)}</span>
              ) : null}
              {names.length ? <small className="muted">Névnap: {names.join(", ")}</small> : null}
            </div>
            <ul>
              {(byDay.get(day) ?? []).map((event) => (
                <li key={event.key}>
                  <button
                    type="button"
                    className={`cal-agenda-item cal-${event.kind}${partnerClass(event)}${event.kind === "office" ? ` office-${event.booking.room}${event.booking.kitchen ? " office-kitchen" : ""}` : ""}${event.kind === "viewing" && event.viewing.status !== "pending" ? " is-done" : ""}`}
                    onClick={() => onOpen(event)}
                  >
                    <span className="cal-agenda-time">
                      {!allDayEvent(event)
                        ? event.kind === "timed_task"
                          ? clock(event.startMin)
                          : `${clock(event.startMin)}–${clock(event.endMin)}`
                        : "egész nap"}
                    </span>
                    <span className="grow">
                      <b>
                        {!allDayEvent(event)
                          ? event.title
                          : `${event.kind === "task" ? "Feladat" : "Visszahívás"}: ${event.title}`}
                      </b>
                      <small className="cell-sub">
                        {event.kind === "office"
                          ? OFFICE_ROOMS[event.booking.room]
                          : event.kind === "viewing"
                            ? [event.viewing.location, STATUS_LABEL[event.viewing.status]]
                                .filter(Boolean)
                                .join(" · ")
                            : event.kind === "task" ||
                                event.kind === "partner" ||
                                event.kind === "timed_task"
                              ? event.work.notes
                              : event.lead.nextFollowUpNote || event.lead.phone || ""}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

function EventDialog({
  event,
  leads,
  onClose,
}: {
  event: CalEvent;
  leads: Map<number, Lead>;
  onClose: () => void;
}) {
  const action = useViewingAction();
  const workAction = usePartnerAction(true);
  const toast = useToast();
  const [editing, setEditing] = useState(false);

  if (event.kind === "followup") {
    const { lead } = event;
    return (
      <Modal
        open
        narrow
        title={`Visszahívás – ${lead.name}`}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn" onClick={onClose}>
              Bezárás
            </button>
            <Link className="btn btn-primary" to={`/ugyfelek/${lead.id}`}>
              <ExternalLink size={15} /> Ügyfélkarton
            </Link>
          </>
        }
      >
        <dl className="cal-details">
          <dt>Dátum</dt>
          <dd>{dayLabel(event.day)}</dd>
          <dt>Telefon</dt>
          <dd>{lead.phone ? <a href={`tel:${lead.phone}`}>{lead.phone}</a> : "nincs megadva"}</dd>
          <dt>Teendő</dt>
          <dd>{lead.nextFollowUpNote || "Nincs megjegyzés"}</dd>
          <dt>Felelős</dt>
          <dd>{lead.ownerName}</dd>
        </dl>
        <p className="field-hint">A visszahívás dátuma az ügyfélkartonon módosítható.</p>
      </Modal>
    );
  }

  if ((event.kind === "task" || event.kind === "partner" || event.kind === "timed_task") && editing)
    return <WorkDialog item={event.work} onClose={onClose} />;
  if (event.kind === "task" || event.kind === "partner" || event.kind === "timed_task")
    return (
      <>
        <Modal open title="Saját naptári tétel" onClose={onClose}>
          <h3>{event.work.title}</h3>
          <p>{event.work.notes}</p>
          <p>{event.work.startAt ? dateTime(event.work.startAt) : event.work.dueDate}</p>
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            <Pencil size={15} /> Szerkesztés
          </button>
          {event.work.customerEvent && event.work.status === "pending" ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={workAction.isPending}
              onClick={() => {
                if (
                  !window.confirm(
                    "Törlöd ezt az eseményt a CRM naptárából? A külső naptárban mentett példány megmarad.",
                  )
                )
                  return;
                workAction.mutate(
                  {
                    action: "status",
                    type: "event",
                    id: event.work.id,
                    revision: event.work.revision,
                    status: "cancelled",
                  },
                  {
                    onSuccess: () => {
                      toast("Az esemény törölve a CRM naptárából.");
                      onClose();
                    },
                    onError: (error) => toast(error.message, "error"),
                  },
                );
              }}
            >
              Esemény törlése
            </button>
          ) : null}
          {!event.work.customerEvent || event.work.customerLeadId || event.work.partnerId ? (
            <Link
              className="btn btn-primary"
              to={
                event.work.customerLeadId
                  ? `/ugyfelek/${event.work.customerLeadId}`
                  : event.work.partnerId
                    ? `/partnerek/${event.work.partnerId}`
                    : `/feladatok?task=${event.work.id}`
              }
              onClick={onClose}
            >
              {event.work.customerLeadId
                ? "Ügyfélkarton megnyitása"
                : event.work.partnerId
                  ? "Partnerkarton megnyitása"
                  : "Feladatlista megnyitása"}
            </Link>
          ) : null}
        </Modal>
      </>
    );
  if (event.kind === "office") return null;
  const { viewing } = event;
  const lead = leads.get(viewing.lead_id);
  if (editing && lead) {
    return <LeadViewingDialog lead={lead} viewing={viewing} onClose={onClose} />;
  }
  const pending = viewing.status === "pending";
  const { date } = viewingTime(viewing.start_at);
  const finish = (next: "cancelled" | "completed") =>
    action.mutate(
      { action: next, viewingId: viewing.id, revision: viewing.revision },
      {
        onSuccess: () => {
          toast(`A megtekintés állapota: ${STATUS_LABEL[next]}.`);
          onClose();
        },
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A művelet nem sikerült.", "error"),
      },
    );

  return (
    <Modal
      open
      title="Ingatlanmegtekintés"
      onClose={onClose}
      footer={
        <>
          {pending ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={action.isPending}
                onClick={() => finish("cancelled")}
              >
                <X size={15} /> Lemondás
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={action.isPending}
                onClick={() => finish("completed")}
              >
                <Check size={15} /> Megtörtént
              </button>
              {lead ? (
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  <Pencil size={15} /> Módosítás
                </button>
              ) : null}
            </>
          ) : null}
          <Link className="btn btn-primary" to={`/ugyfelek/${viewing.lead_id}`}>
            <ExternalLink size={15} /> Ügyfélkarton
          </Link>
        </>
      }
    >
      <div className="stack">
        <div className="row-wrap">
          <b className="cal-details-title">{viewing.property}</b>
          <span className={STATUS_TONE[viewing.status] ?? "chip chip-neutral"}>
            {STATUS_LABEL[viewing.status] ?? viewing.status}
          </span>
        </div>
        <dl className="cal-details">
          <dt>Időpont</dt>
          <dd>
            {date} {WEEKDAYS[weekday(event.day)]}, {clock(event.startMin)}–{clock(event.endMin)}
          </dd>
          <dt>Ügyfél</dt>
          <dd>{viewing.customer_name}</dd>
          <dt>Telefon</dt>
          <dd>
            {viewing.recipient_phone ? (
              <a href={`tel:${viewing.recipient_phone}`}>{viewing.recipient_phone}</a>
            ) : (
              "nincs megadva"
            )}
          </dd>
          <dt>Helyszín</dt>
          <dd>
            {viewing.location ? (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(viewing.location)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MapPin size={13} /> {viewing.location}
              </a>
            ) : (
              "–"
            )}
          </dd>
        </dl>
        {pending ? (
          <div className="stack">
            <span className="field-label">Hozzáadás a saját naptáradhoz</span>
            <AddToCalendar small resolve={viewingCalendarLink(viewing)} />
          </div>
        ) : null}
        <p className="field-hint">
          A visszaigazoló és emlékeztető SMS az ügyfélkarton „Megtekintések” részében küldhető.
        </p>
      </div>
    </Modal>
  );
}

/** Új esemény: megtekintés egy ügyféllel (a CRM-ben rögzül), vagy saját naptárbejegyzés. */
function CreateDialog({
  start,
  leads,
  onClose,
}: {
  start: string;
  leads: Lead[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"choose" | "viewing" | "personal">("choose");
  const open = leads.filter((lead) => lead.status !== "closed");
  const [leadId, setLeadId] = useState(String(open[0]?.id ?? ""));
  const [confirmed, setConfirmed] = useState(false);
  const lead = open.find((item) => String(item.id) === leadId);
  const [day, time] = start.split("T") as [string, string];

  if (mode === "personal") return <QuickCalendarDialog initialStart={start} onClose={onClose} />;
  if (mode === "viewing" && confirmed && lead)
    return <LeadViewingDialog lead={lead} initialStart={start} onClose={onClose} />;

  return (
    <Modal
      open
      narrow
      title={`Új esemény – ${dayLabel(day)}, ${time}`}
      onClose={onClose}
      footer={
        mode === "viewing" ? (
          <>
            <button type="button" className="btn" onClick={() => setMode("choose")}>
              Vissza
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!lead}
              onClick={() => setConfirmed(true)}
            >
              Tovább
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onClose}>
            Mégse
          </button>
        )
      }
    >
      {mode === "choose" ? (
        <div className="cal-create">
          <button type="button" className="cal-create-option" onClick={() => setMode("viewing")}>
            <CalendarPlus size={20} />
            <span>
              <b>Megtekintés ügyféllel</b>
              <small>
                A CRM-ben rögzül, megjelenik ebben a naptárban, és indítható a visszaigazoló SMS.
              </small>
            </span>
          </button>
          <button type="button" className="cal-create-option" onClick={() => setMode("personal")}>
            <CalendarClock size={20} />
            <span>
              <b>Saját naptárbejegyzés</b>
              <small>
                Visszahívás, találkozó, határidő – közvetlenül a Google vagy Apple naptáradba kerül.
              </small>
            </span>
          </button>
        </div>
      ) : (
        <label className="field">
          <span className="field-label">Ügyfél</span>
          <select
            className="select"
            value={leadId}
            onChange={(event) => setLeadId(event.target.value)}
          >
            {open.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          {!open.length ? <span className="field-hint">Nincs aktív ügyfél.</span> : null}
        </label>
      )}
    </Modal>
  );
}
