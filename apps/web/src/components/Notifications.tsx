import { Bell, CheckCheck, Inbox } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useNotificationAction, useNotifications } from "../api/crm";
import { dateTime } from "../lib/format";
import { notificationPath } from "../lib/links";
import { NotificationStatus } from "./NotificationStatus";
import { EmptyState } from "./PageState";

/** Harang: intézendő értesítések, külön megtekintési és rendezési állapot. */
export function NotificationsButton() {
  const { data } = useNotifications();
  const action = useNotificationAction();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unread = data?.attentionCount ?? 0;

  const items = data?.pending.slice(0, 10) ?? [];

  const markRead = (id: number) => action.mutate({ action: "mark_read", id });
  const openItem = (id: number, leadId: number | null, url: string) => {
    markRead(id);
    setOpen(false);
    const target = leadId ? `/ugyfelek/${leadId}` : notificationPath(url);
    if (target) navigate(target);
  };

  return (
    <div className="notification-wrap" ref={wrap}>
      <button
        type="button"
        className="icon-btn"
        aria-label={unread ? `${unread} figyelmet igénylő értesítés` : "Értesítések"}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={19} />
        {unread ? <span className="badge">{unread > 9 ? "9+" : unread}</span> : null}
      </button>

      {open ? (
        <div className="popover" role="dialog" aria-label="Értesítések">
          <div className="popover-head">
            <b>Értesítések</b>
            {unread ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => action.mutate({ action: "mark_all_read" })}
              >
                <CheckCheck size={15} /> Mind olvasott
              </button>
            ) : null}
          </div>
          <div className="popover-body">
            {items.length ? (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.readAt ? "notification" : "notification unread"}
                  onClick={() => openItem(item.id, item.leadId, item.url)}
                >
                  <span className="notification-dot" aria-hidden="true" />
                  <span className="notification-text">
                    <b>{item.title}</b>
                    <NotificationStatus item={item} />
                    {item.body ? <span>{item.body}</span> : null}
                    <small>
                      {item.actorName ? `${item.actorName} · ` : ""}
                      {dateTime(item.createdAt)}
                    </small>
                  </span>
                </button>
              ))
            ) : (
              <EmptyState icon={<Inbox size={20} className="muted" />} title="Nincs értesítés">
                Itt jelennek meg az új ügyfelek, bejegyzések és utánkövetések.
              </EmptyState>
            )}
          </div>
          <Link className="popover-foot" to="/ertesitesek" onClick={() => setOpen(false)}>
            Összes értesítés
          </Link>
        </div>
      ) : null}
    </div>
  );
}
