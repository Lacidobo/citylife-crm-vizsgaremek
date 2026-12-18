import { useId, useRef, useState } from "react";
import { addMonths, days, MONTHS, viewRange, WEEKDAYS_SHORT } from "../lib/calendar-grid";

/** A gyors eseményablak helyi időpontja; a szerver továbbra is budapesti időként kezeli. */
export function CalendarStartPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(value.slice(0, 7) + "-01");
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const date = value.slice(0, 10);
  const hour = value.slice(11, 13);
  const minute = value.slice(14, 16);
  const range = viewRange("month", month);
  return (
    <div className="stack">
      <span className="field-label">Kezdés (magyar idő szerint)</span>
      <fieldset
        className="row-wrap"
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        aria-label="Kezdés dátuma és ideje"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
      >
        <div className="stack">
          <button
            ref={trigger}
            type="button"
            className="btn"
            aria-label="Dátum kiválasztása"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => {
              setMonth(date.slice(0, 7) + "-01");
              setOpen(!open);
            }}
          >
            {date.replaceAll("-", ". ")}.
          </button>
          {open ? (
            <section
              id={id}
              aria-label="Nap kiválasztása"
              className="card card-pad stack"
              style={{ width: "min(100%, 20rem)" }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setOpen(false);
                  trigger.current?.focus();
                }
              }}
            >
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="Előző hónap"
                  onClick={() => setMonth(addMonths(month, -1))}
                >
                  ‹
                </button>
                <b aria-live="polite">
                  {month.slice(0, 4)}. {MONTHS[Number(month.slice(5, 7)) - 1]}
                </b>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="Következő hónap"
                  onClick={() => setMonth(addMonths(month, 1))}
                >
                  ›
                </button>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                  gap: "0.2rem",
                }}
              >
                {WEEKDAYS_SHORT.map((label) => (
                  <span key={label} aria-hidden="true" style={{ textAlign: "center" }}>
                    {label}
                  </span>
                ))}
                {days(range.start, range.end).map((day) => (
                  <button
                    key={day}
                    type="button"
                    className={`btn btn-sm${day === date ? " btn-primary" : ""}`}
                    style={{
                      padding: "0.3rem",
                      opacity: day.slice(0, 7) === month.slice(0, 7) ? 1 : 0.5,
                    }}
                    aria-label={day}
                    aria-pressed={day === date}
                    onClick={() => {
                      onChange(`${day}T${hour}:${minute}`);
                      setOpen(false);
                      trigger.current?.focus();
                    }}
                  >
                    {Number(day.slice(8))}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
        <label className="field">
          <span className="field-label">Óra</span>
          <select
            className="select"
            value={hour}
            onFocus={() => setOpen(false)}
            onChange={(event) => onChange(`${date}T${event.target.value}:${minute}`)}
          >
            {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")).map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Perc</span>
          <select
            className="select"
            value={minute}
            onFocus={() => setOpen(false)}
            onChange={(event) => onChange(`${date}T${hour}:${event.target.value}`)}
          >
            {["00", "15", "30", "45"].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
    </div>
  );
}
