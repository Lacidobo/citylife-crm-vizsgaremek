import {
  localMinute,
  OFFICE_ROOMS,
  OFFICE_STATES,
  type OfficeBooking,
  type OfficeProposal,
  type OfficeRoom,
  officeTitle,
} from "@crm/domain";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import { useCrm } from "../api/crm";
import { useOfficeAction, useOfficeBooking } from "../api/office-bookings";
import type { CalendarTarget } from "../lib/calendar-target";
import { dateTime } from "../lib/format";
import { AddToCalendar } from "./AddToCalendar";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

export function officeCalendarLink(
  booking: OfficeBooking,
  target: CalendarTarget,
): string | Promise<string> {
  const path = `/api/office-bookings/${encodeURIComponent(booking.id)}/calendar?target=${target}`;
  return target === "apple" ? `${path}&open=1` : api<{ url: string }>(path).then((r) => r.url);
}

export function OfficeBookingForm({
  booking,
  start,
  proposal,
  onSaved,
  onCancel,
  compact = false,
}: {
  booking?: OfficeBooking;
  start?: string;
  proposal?: OfficeProposal;
  onSaved: (booking: OfficeBooking) => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const { data } = useCrm();
  const action = useOfficeAction();
  const toast = useToast();
  const fallback = start ?? `${localMinute(Date.now() + 86_400_000).slice(0, 10)}T09:00`;
  const [kind, setKind] = useState(booking?.kind ?? "own");
  const [room, setRoom] = useState<OfficeRoom>(proposal?.room ?? booking?.room ?? "sofa");
  const initial = proposal?.localStart ?? booking?.localStart ?? fallback;
  const [date, setDate] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11));
  const [duration, setDuration] = useState(
    proposal
      ? Math.round(
          (Date.parse(`${proposal.localEnd}:00Z`) - Date.parse(`${proposal.localStart}:00Z`)) /
            60_000,
        )
      : booking
        ? Math.round((Date.parse(booking.endAt) - Date.parse(booking.startAt)) / 60_000)
        : 60,
  );
  const [startOccurrence, setStartOccurrence] = useState("");
  const [endOccurrence, setEndOccurrence] = useState("");
  const [topic, setTopic] = useState(booking?.topic ?? "");
  const [subject, setSubject] = useState(booking?.subject ?? "");
  const [customerName, setCustomerName] = useState(booking?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(booking?.customerPhone ?? "");
  const [customerEmail, setCustomerEmail] = useState(booking?.customerEmail ?? "");
  const [kitchen, setKitchen] = useState(booking?.kitchen ?? false);
  const kitchenProjects = ["ORIENT Park", "Csap Residence", "Postakert", "Mester 20"];
  const initialProject = booking?.kitchenProject ?? "";
  const [projectChoice, setProjectChoice] = useState(
    initialProject && !kitchenProjects.includes(initialProject) ? "other" : initialProject,
  );
  const [otherProject, setOtherProject] = useState(
    initialProject && !kitchenProjects.includes(initialProject) ? initialProject : "",
  );
  const [kitchenApartment, setKitchenApartment] = useState(booking?.kitchenApartment ?? "");
  const kitchenProject = projectChoice === "other" ? otherProject : projectChoice;
  const organizer = booking?.organizerId ?? data?.viewer.id;
  const [guestIds, setGuestIds] = useState(
    booking?.participants.filter((p) => p.id !== organizer).map((p) => p.id) ?? [],
  );
  const [error, setError] = useState("");
  // A nyitott szerkesztő eredeti verzióját küldjük: háttérfrissítés nem írhatja felül a konkurens módosításvédelmet.
  const [revision] = useState(booking?.revision);
  const prefix = compact ? "office-inline" : "office-edit";
  const field = (name: string) => `${prefix}-${name}`;
  if (!data) return null;
  return (
    <form
      className="stack office-form"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        const localStart = `${date}T${time}`;
        const localEnd = new Date(Date.parse(`${localStart}:00Z`) + duration * 60_000)
          .toISOString()
          .slice(0, 16);
        action.mutate(
          {
            action: booking ? "update" : "create",
            id: booking?.id,
            revision,
            room,
            kind,
            localStart,
            localEnd,
            startOccurrence,
            endOccurrence,
            topic,
            subject,
            customerName,
            customerPhone,
            customerEmail,
            kitchen,
            kitchenProject,
            kitchenApartment,
            participantIds: kind === "shared" ? guestIds : [],
          },
          {
            onSuccess: (result) => {
              toast(
                booking
                  ? "A foglalás módosult."
                  : kind === "own"
                    ? "A foglalás rögzítve."
                    : "Az időpontkérés elküldve.",
              );
              onSaved(result.booking);
            },
            onError: (cause) =>
              setError(cause instanceof Error ? cause.message : "A mentés nem sikerült."),
          },
        );
      }}
    >
      <fieldset className="segmented">
        <legend className="sr-only">Foglalás típusa</legend>
        {(
          [
            ["own", "Saját foglalás"],
            ["shared", "Közös időpont"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <fieldset>
        <legend className="field-label">Helyszín *</legend>
        <div className="office-rooms">
          {Object.entries(OFFICE_ROOMS).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`office-room ${room === value ? "selected" : ""}`}
              aria-pressed={room === value}
              onClick={() => setRoom(value as OfficeRoom)}
            >
              <span className={`office-dot office-${value}`} />
              <b>{label}</b>
              <small>{value === "sofa" ? "Nagy TV · bemutatók" : "Legfeljebb 5 fő"}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor={field("date")}>Dátum *</label>
        <input
          className="input"
          id={field("date")}
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={field("time")}>Kezdés *</label>
          <input
            className="input"
            id={field("time")}
            type="time"
            required
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={field("duration")}>Időtartam (perc) *</label>
          <input
            className="input"
            id={field("duration")}
            type="number"
            required
            min={1}
            max={720}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
          />
        </div>
      </div>
      {kind === "shared" ? (
        <>
          <fieldset>
            <legend className="field-label">Meghívott kollégák *</legend>
            <div className="office-guests">
              {data.team
                .filter((p) => p.id !== organizer)
                .map((p) => (
                  <label className="check" key={p.id}>
                    <input
                      type="checkbox"
                      checked={guestIds.includes(p.id)}
                      onChange={(e) =>
                        setGuestIds((ids) =>
                          e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {p.name}
                  </label>
                ))}
            </div>
          </fieldset>
        </>
      ) : null}
      <label className="check office-kitchen-check">
        <input type="checkbox" checked={kitchen} onChange={(e) => setKitchen(e.target.checked)} />
        <strong>Konyhás ügy</strong>
      </label>
      {kitchen ? (
        <div className="stack office-kitchen-fields">
          <div className="field">
            <label htmlFor={field("kitchenProject")}>Projekt *</label>
            <select
              className="select"
              id={field("kitchenProject")}
              value={projectChoice}
              onChange={(e) => setProjectChoice(e.target.value)}
              required
            >
              <option value="">Válassz projektet</option>
              {kitchenProjects.map((name) => (
                <option value={name} key={name}>
                  {name}
                </option>
              ))}
              <option value="other">Egyéb projekt</option>
            </select>
          </div>
          {projectChoice === "other" ? (
            <div className="field">
              <label htmlFor={field("otherProject")}>Projekt neve *</label>
              <input
                className="input"
                id={field("otherProject")}
                value={otherProject}
                maxLength={200}
                required
                onChange={(e) => setOtherProject(e.target.value)}
              />
            </div>
          ) : null}
          <div className="field">
            <label htmlFor={field("kitchenApartment")}>Lakásszám *</label>
            <input
              className="input"
              id={field("kitchenApartment")}
              value={kitchenApartment}
              maxLength={100}
              required
              onChange={(e) => setKitchenApartment(e.target.value)}
              placeholder="Pl. C / L4-19"
            />
          </div>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={field("customer")}>
          {kind === "shared" || kitchen ? "Ügyfél neve *" : "Ügyfél neve"}
        </label>
        <input
          className="input"
          id={field("customer")}
          required={kind === "shared" || kitchen}
          maxLength={200}
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={field("subject")}>Tárgy</label>
        <input
          className="input"
          id={field("subject")}
          maxLength={200}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="A találkozó oka, témája röviden"
        />
      </div>
      <div className="field">
        <label htmlFor={field("topic")}>
          {kind === "own" ? "Találkozó típusa *" : "Milyen ügyben érkezik, mi a téma? *"}
        </label>
        <textarea
          className="textarea"
          id={field("topic")}
          required
          maxLength={500}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={
            kind === "own"
              ? "Pl. demó, foglalózás, szerződés"
              : "Pl. adásvételi szerződés egyeztetése"
          }
        />
      </div>
      <details className="office-contact" open={kitchen ? true : undefined}>
        <summary>Ügyfél elérhetőségei {kitchen ? "· kötelező" : "· opcionális"}</summary>
        <div className="stack">
          <div className="field">
            <label htmlFor={field("phone")}>Telefonszám</label>
            <input
              className="input"
              id={field("phone")}
              type="tel"
              required={kitchen}
              maxLength={40}
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={field("email")}>E-mail-cím</label>
            <input
              className="input"
              id={field("email")}
              type="email"
              required={kitchen}
              maxLength={254}
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />
          </div>
        </div>
      </details>
      <details>
        <summary>Óraátállítási időpont pontosítása</summary>
        <p className="field-hint">Csak a kétszer előforduló őszi órában szükséges.</p>
        {(
          [
            ["start", "Kezdés", startOccurrence, setStartOccurrence],
            ["end", "Befejezés", endOccurrence, setEndOccurrence],
          ] as const
        ).map(([key, label, value, set]) => (
          <div className="field" key={key}>
            <label htmlFor={field(`${key}Occurrence`)}>{label}</label>
            <select
              className="select"
              id={field(`${key}Occurrence`)}
              value={value}
              onChange={(e) => set(e.target.value)}
            >
              <option value="">Automatikus</option>
              <option value="earlier">Első előfordulás</option>
              <option value="later">Második előfordulás</option>
            </select>
          </div>
        ))}
      </details>
      <p className="office-info">
        {kind === "own"
          ? "Rögzítés után a foglalás a saját CRM-naptáradban is megjelenik."
          : "A meghívott kollégák elfogadhatják az időpontot, vagy másikat javasolhatnak. Módosítás után új elfogadás szükséges."}
      </p>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary" disabled={action.isPending}>
          {action.isPending
            ? "Mentés…"
            : booking
              ? "Módosítás mentése"
              : kind === "own"
                ? "Foglalás rögzítése"
                : "Időpontkérés küldése"}
        </button>
        {onCancel ? (
          <button type="button" className="btn" disabled={action.isPending} onClick={onCancel}>
            Mégse
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function OfficeBookingDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: crm } = useCrm();
  const query = useOfficeBooking(id);
  const action = useOfficeAction();
  const toast = useToast();
  const [editing, setEditing] = useState(false),
    [proposing, setProposing] = useState(false);
  const [proposal, setProposal] = useState<OfficeProposal | undefined>();
  const [error, setError] = useState("");
  const booking = query.data?.booking;
  const viewer = crm?.viewer;
  const mutate = (next: string, extra: Record<string, unknown> = {}) => {
    if (!booking) return;
    setError("");
    action.mutate(
      { action: next, id: booking.id, revision: booking.revision, ...extra },
      {
        onSuccess: () => {
          toast("A foglalás frissült.");
          setProposing(false);
        },
        onError: (e) => setError(e instanceof Error ? e.message : "A művelet nem sikerült."),
      },
    );
  };
  if (!booking || !viewer)
    return (
      <Modal open title="Irodafoglalás" onClose={onClose}>
        <p role="status">{query.error instanceof Error ? query.error.message : "Betöltés…"}</p>
      </Modal>
    );
  const managing = booking.organizerId === viewer.id || viewer.role === "admin";
  const member = booking.participants.find((p) => p.id === viewer.id);
  const active = booking.state === "pending" || booking.state === "confirmed";
  const future = Date.parse(booking.startAt) > Date.now();
  return (
    <Modal
      open
      dirty={editing}
      title={editing ? "Foglalás szerkesztése" : "Irodafoglalás"}
      onClose={onClose}
    >
      {editing ? (
        <OfficeBookingForm
          key={proposal ? JSON.stringify(proposal) : booking.id}
          booking={booking}
          proposal={proposal}
          onCancel={() => {
            setEditing(false);
            setProposal(undefined);
          }}
          onSaved={() => {
            setEditing(false);
            setProposal(undefined);
          }}
        />
      ) : (
        <div className="stack">
          <span className={`chip ${booking.state === "confirmed" ? "chip-ok" : "chip-neutral"}`}>
            {OFFICE_STATES[booking.state]}
          </span>
          <h3>{officeTitle(booking)}</h3>
          {booking.kitchen ? <span className="chip office-kitchen-badge">KONYHA</span> : null}
          <dl className="cal-details">
            {booking.kitchen ? (
              <>
                <dt>Projekt</dt>
                <dd>{booking.kitchenProject}</dd>
                <dt>Lakásszám</dt>
                <dd>{booking.kitchenApartment}</dd>
              </>
            ) : null}
            <dt>Helyszín</dt>
            <dd>{OFFICE_ROOMS[booking.room]}</dd>
            <dt>Kezdés</dt>
            <dd>{dateTime(booking.startAt)}</dd>
            <dt>Befejezés</dt>
            <dd>{dateTime(booking.endAt)}</dd>
            <dt>Szervező</dt>
            <dd>{booking.participants[0]?.name}</dd>
            <dt>Téma</dt>
            <dd>{booking.topic}</dd>
            {booking.subject ? (
              <>
                <dt>Tárgy</dt>
                <dd>{booking.subject}</dd>
              </>
            ) : null}
            {booking.customerName ? (
              <>
                <dt>Ügyfél</dt>
                <dd>{booking.customerName}</dd>
              </>
            ) : null}
            {booking.customerPhone ? (
              <>
                <dt>Telefon</dt>
                <dd>
                  <a href={`tel:${booking.customerPhone}`}>{booking.customerPhone}</a>
                </dd>
              </>
            ) : null}
            {booking.customerEmail ? (
              <>
                <dt>E-mail</dt>
                <dd>
                  <a href={`mailto:${booking.customerEmail}`}>{booking.customerEmail}</a>
                </dd>
              </>
            ) : null}
          </dl>
          {booking.kind === "shared" ? (
            <div className="office-responses">
              {booking.participants.map((p) => (
                <div key={p.id}>
                  <span>
                    {p.name}
                    {p.id === booking.organizerId ? " · szervező" : ""}
                  </span>
                  <span className="chip chip-neutral">
                    {p.response === "accepted"
                      ? "Elfogadta"
                      : p.response === "declined"
                        ? "Elutasította"
                        : "Válaszra vár"}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="row-wrap">
            {booking.kitchen &&
            booking.state === "confirmed" &&
            booking.participants.some((p) => p.id === viewer.id) ? (
              <a
                className="btn"
                href={`/api/office-bookings/${encodeURIComponent(booking.id)}/calendar?target=kitchen`}
                download={`konyha-${booking.id}.ics`}
              >
                Konyha .ics export
              </a>
            ) : null}
            {managing && booking.state !== "cancelled" && future ? (
              <>
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  <Pencil size={15} />
                  Szerkesztés
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={action.isPending}
                  onClick={() => {
                    if (window.confirm("Lemondod ezt az irodafoglalást?")) mutate("cancel");
                  }}
                >
                  <Trash2 size={15} />
                  Lemondás
                </button>
              </>
            ) : null}
            {booking.organizerId !== viewer.id && member && active && future ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={action.isPending || member.response === "accepted"}
                  onClick={() => mutate("accept")}
                >
                  <Check size={15} />
                  Elfogadom
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={action.isPending}
                  onClick={() => setProposing((v) => !v)}
                >
                  Másik időpontot javaslok
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={action.isPending}
                  onClick={() => {
                    if (
                      window.confirm("Elutasítod az időpontot? A helyszín foglalása felszabadul.")
                    )
                      mutate("decline");
                  }}
                >
                  <X size={15} />
                  Elutasítom
                </button>
              </>
            ) : null}
          </div>
          {proposing ? (
            <form
              className="stack office-proposal"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                mutate("propose", Object.fromEntries(fd));
              }}
            >
              <h3>Másik időpont javaslata</h3>
              <div className="field">
                <label htmlFor="proposal-start">Kezdés</label>
                <input
                  className="input"
                  id="proposal-start"
                  name="localStart"
                  type="datetime-local"
                  required
                  defaultValue={booking.localStart}
                />
              </div>
              <div className="field">
                <label htmlFor="proposal-end">Befejezés</label>
                <input
                  className="input"
                  id="proposal-end"
                  name="localEnd"
                  type="datetime-local"
                  required
                  defaultValue={booking.localEnd}
                />
              </div>
              <div className="field">
                <label htmlFor="proposal-room">Helyszín</label>
                <select
                  className="select"
                  id="proposal-room"
                  name="room"
                  defaultValue={booking.room}
                >
                  <option value="sofa">Kanapé</option>
                  <option value="meeting">Tárgyaló</option>
                </select>
              </div>
              <p className="field-hint">
                A javaslat még nem foglal új helyszínt. A szervezőnek el kell fogadnia, majd a
                résztvevők újra visszajeleznek.
              </p>
              <button type="submit" className="btn btn-primary" disabled={action.isPending}>
                Javaslat küldése
              </button>
            </form>
          ) : null}
          {booking.proposals.map((p) => (
            <div className="office-info" key={p.userId}>
              <b>{p.name} javaslata</b>
              <p>
                {p.localStart.replace("T", " ")} – {p.localEnd.slice(11)} · {OFFICE_ROOMS[p.room]}
              </p>
              {managing && active && future ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setProposal(p);
                    setEditing(true);
                  }}
                >
                  Javaslat betöltése szerkesztéshez
                </button>
              ) : null}
            </div>
          ))}
          {booking.state === "confirmed" && member?.response === "accepted" ? (
            <div className="stack">
              <AddToCalendar
                deviceCalendar
                resolve={(target) => officeCalendarLink(booking, target)}
              />
              <p className="field-hint">
                A naptáresemény megnyitását az eszköz és a böngésző kezeli. Ha a böngésző letöltést
                ajánl fel, a fájlt a naptáralkalmazásban tudod megnyitni.
              </p>
              <p className="field-hint">
                A külső naptárba mentés egyszeri másolat. Későbbi változáskor a CRM frissül
                automatikusan; az Apple/Google-be mentett eseményt külön frissítsd.
              </p>
            </div>
          ) : null}
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
