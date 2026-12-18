import { OFFICE_ROOMS, OFFICE_STATES, officeTitle } from "@crm/domain";
import { CalendarClock, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOfficeBookings } from "../api/office-bookings";
import { CalendarBoard } from "../components/CalendarBoard";
import { OfficeBookingDialog, OfficeBookingForm } from "../components/OfficeBookingDialog";
import { type CalendarView, isDay, today, VIEWS, viewInstants } from "../lib/calendar-grid";
import { dateTime } from "../lib/format";

export function OfficeBookingsPage() {
  const [params, setParams] = useSearchParams();
  const view: CalendarView = VIEWS.find(([v]) => v === params.get("view"))?.[0] ?? "week";
  const anchor = isDay(params.get("date")) ? params.get("date")! : today();
  const { from, to } = viewInstants(view, anchor);
  const bookings = useOfficeBookings(from, to);
  const [start, setStart] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLElement>(null);
  const selected = params.get("booking");
  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("booking", id);
    else next.delete("booking");
    setParams(next, { replace: true });
  };
  const create = (next?: string) => {
    setStart(next);
    setFormKey((k) => k + 1);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const list = (bookings.data?.bookings ?? []).filter((b) => !b.id.startsWith("weekly-"));
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Munkaterület</p>
          <h1>Irodafoglalás</h1>
          <p>Ügyfélfogadás és közös időpontok · Kanapé és Tárgyaló.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => create()}>
          <Plus size={16} />
          Új foglalás
        </button>
      </div>
      <div className="office-layout">
        <div className="stack">
          <CalendarBoard leads={[]} officeMode onOfficeCreate={create} />
          <details className="card office-list">
            <summary>
              Kért és jóváhagyott időpontok <span className="chip chip-neutral">{list.length}</span>
            </summary>
            {bookings.isLoading ? (
              <p className="card-pad" role="status">
                Betöltés…
              </p>
            ) : null}
            {bookings.error ? (
              <p className="card-pad field-error" role="alert">
                Az időpontlista nem tölthető be.
              </p>
            ) : null}
            {!bookings.isLoading && !bookings.error && !list.length ? (
              <p className="card-pad muted">Ebben az időszakban még nincs foglalás.</p>
            ) : null}
            {list.map((b) => (
              <button
                key={b.id}
                type="button"
                className="office-list-item"
                onClick={() => select(b.id)}
              >
                <span className={`office-dot office-${b.room}`} />
                <span>
                  <b>{officeTitle(b)}</b>
                  <small>
                    {dateTime(b.startAt)} · {OFFICE_ROOMS[b.room]} · {OFFICE_STATES[b.state]}
                  </small>
                </span>
              </button>
            ))}
          </details>
          <p className="field-hint">
            Keddenként 09:00–12:00 között CityLife heti meeting: a Kanapé nem foglalható, a Tárgyaló
            igen. A naptár budapesti idő szerint mutatja az eseményeket.
          </p>
        </div>
        <section className="card card-pad office-new" ref={formRef} aria-label="Új irodafoglalás">
          <p className="eyebrow">Új időpont</p>
          <h2>
            <CalendarClock size={19} />
            Foglalj helyet
          </h2>
          <OfficeBookingForm
            compact
            key={formKey}
            start={start}
            onSaved={(b) => {
              select(b.id);
              setFormKey((k) => k + 1);
            }}
          />
        </section>
      </div>
      {selected ? <OfficeBookingDialog id={selected} onClose={() => select(null)} /> : null}
    </>
  );
}
