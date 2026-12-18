import { PARTNER_EVENT_TYPES, type WorkItem } from "@crm/domain";
import { useState } from "react";
import { Link } from "react-router-dom";
import { usePartnerAction, usePersonalWork } from "../api/partners";
import { dateTime } from "../lib/format";
import { Modal } from "./Modal";
import { ErrorPanel } from "./PageState";

export function WorkEditor({
  partnerId,
  item,
  type,
  onClose,
}: {
  partnerId?: number;
  item?: WorkItem;
  type: "task" | "event";
  onClose: () => void;
}) {
  const action = usePartnerAction(true);
  const [openedRevision] = useState(item?.revision);
  const [title, setTitle] = useState(item?.title ?? ""),
    [notes, setNotes] = useState(item?.notes ?? "");
  const [due, setDue] = useState(item?.dueDate ?? ""),
    [start, setStart] = useState(item?.localStart ?? "");
  const [dueTime, setDueTime] = useState(item?.dueTime ?? "");
  const [duration, setDuration] = useState(item?.duration || 60),
    [location, setLocation] = useState(item?.location ?? "");
  const [eventType, setEventType] = useState(item?.eventType ?? "meeting"),
    [occurrence, setOccurrence] = useState("");
  return (
    <Modal
      open
      title={
        item ? "Saját tétel szerkesztése" : type === "task" ? "Új feladat" : "Új naptári esemény"
      }
      onClose={onClose}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate(
            {
              action: item ? "update" : "create",
              type,
              id: item?.id,
              revision: openedRevision,
              partnerId,
              title,
              notes,
              dueDate: due,
              dueTime,
              localStart: start,
              duration,
              location,
              eventType,
              occurrence,
            },
            { onSuccess: onClose },
          );
        }}
      >
        <label>
          Megnevezés
          <input
            className="input"
            required
            maxLength={item?.customerEvent ? 1000 : 200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Megjegyzés
          <textarea
            className="textarea"
            maxLength={20000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        {type === "task" ? (
          <>
            <label>
              Határidő
              <input
                className="input"
                type="date"
                value={due}
                onChange={(e) => {
                  setDue(e.target.value);
                  if (!e.target.value) setDueTime("");
                }}
              />
            </label>
            <label>
              Időpont (óra–perc, Budapest)
              <input
                className="input"
                type="time"
                step={60}
                value={dueTime}
                disabled={!due}
                onChange={(e) => {
                  setDueTime(e.target.value);
                  setOccurrence("");
                }}
              />
            </label>
            <p className="field-hint">
              Időponttal a feladat a naptár megfelelő órájához kerül. Időpont nélkül egész napos
              marad.
            </p>
          </>
        ) : (
          <>
            <label>
              Típus
              <select
                className="select"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
              >
                {Object.entries(PARTNER_EVENT_TYPES).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Kezdés (Budapest)
              <input
                className="input"
                type="datetime-local"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              Időtartam (perc)
              <input
                className="input"
                type="number"
                min={15}
                max={item?.customerEvent ? 1440 : 720}
                step={15}
                required
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              />
            </label>
            <label>
              Helyszín
              <input
                className="input"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </label>
          </>
        )}
        {type === "event" || dueTime ? (
          <>
            <label>
              Óraátállításkor ismétlődő időpont
              <select
                className="select"
                value={occurrence}
                onChange={(e) => setOccurrence(e.target.value)}
              >
                <option value="">Automatikus / nem ismétlődő</option>
                <option value="earlier">Első előfordulás</option>
                <option value="later">Második előfordulás</option>
              </select>
            </label>
          </>
        ) : null}
        {action.isError ? (
          <p role="alert" className="field-error">
            {action.error.message}
          </p>
        ) : null}
        <div className="row-wrap">
          <button className="btn btn-primary" type="submit" disabled={action.isPending}>
            Mentés
          </button>
          <button className="btn" type="button" onClick={onClose} disabled={action.isPending}>
            Mégse
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function WorkDialog({ item, onClose }: { item: WorkItem; onClose: () => void }) {
  return (
    <WorkEditor
      type={item.type}
      item={item}
      partnerId={item.partnerId ?? undefined}
      onClose={onClose}
    />
  );
}
export function WorkList({ items }: { items: WorkItem[] }) {
  const action = usePartnerAction(true);
  const [editing, setEditing] = useState<WorkItem | null>(null);
  return (
    <>
      <ul className="list">
        {items.map((item) => (
          <li className="list-row partner-work-row" key={`${item.type}:${item.id}`}>
            <div className="grow">
              <b>{item.title}</b>
              <small className="cell-sub">
                {item.type === "task"
                  ? [item.dueDate, item.dueTime].filter(Boolean).join(" ") || "Nincs határidő"
                  : dateTime(item.startAt)}{" "}
                ·{" "}
                {item.status === "completed"
                  ? "Teljesítve"
                  : item.status === "cancelled"
                    ? "Törölve"
                    : "Intézendő"}
              </small>
              {item.partnerId ? (
                <Link to={`/partnerek/${item.partnerId}`}>{item.partnerName}</Link>
              ) : null}
              {item.notes ? <p>{item.notes}</p> : null}
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" onClick={() => setEditing(item)}>
                Szerkesztés
              </button>
              {!["completed", "cancelled"].includes(item.status) ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate({
                        action: "status",
                        type: item.type,
                        id: item.id,
                        revision: item.revision,
                        status: "completed",
                      })
                    }
                  >
                    Teljesítve
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate({
                        action: "status",
                        type: item.type,
                        id: item.id,
                        revision: item.revision,
                        status: "cancelled",
                      })
                    }
                  >
                    Törlés
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({
                      action: "status",
                      type: item.type,
                      id: item.id,
                      revision: item.revision,
                      status: item.type === "task" ? "open" : "pending",
                    })
                  }
                >
                  Újranyitás
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {action.isError ? <p role="alert">{action.error.message}</p> : null}
      {editing ? <WorkDialog item={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
export function PartnerWork({ partnerId }: { partnerId: number }) {
  const work = usePersonalWork(partnerId);
  const [creating, setCreating] = useState<"task" | "event" | null>(null);
  const [all, setAll] = useState(false);
  if (work.error) return <ErrorPanel error={work.error} onRetry={() => work.refetch()} />;
  const items = [...(work.data?.tasks ?? []), ...(work.data?.events ?? [])].filter(
    (i) => all || !["completed", "cancelled"].includes(i.status),
  );
  return (
    <section className="card card-pad stack">
      <div className="section-head">
        <h2>Saját feladatok és események</h2>
        <div className="row-wrap">
          <button className="btn" type="button" onClick={() => setCreating("task")}>
            Új feladat
          </button>
          <button className="btn" type="button" onClick={() => setCreating("event")}>
            Új esemény
          </button>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        Elintézettek is
      </label>
      {work.isLoading ? (
        <p role="status">Betöltés…</p>
      ) : items.length ? (
        <WorkList items={items} />
      ) : (
        <p className="muted">Még nincs saját tétel.</p>
      )}
      {creating ? (
        <WorkEditor type={creating} partnerId={partnerId} onClose={() => setCreating(null)} />
      ) : null}
    </section>
  );
}
