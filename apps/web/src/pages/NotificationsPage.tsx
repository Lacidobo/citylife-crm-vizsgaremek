import {
  isInformationalNotification,
  isNotificationCategory,
  notificationCategories,
} from "@crm/domain";
import { CheckCheck, Inbox, Settings as SettingsIcon } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useNotificationAction, useNotifications } from "../api/crm";
import { NotificationStatus } from "../components/NotificationStatus";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { dateTime } from "../lib/format";
import { notificationPath } from "../lib/links";
import { notificationCategoryLabels } from "../lib/notification-summary";

/** Lapozható előzmény és intézendő lista; a megtekintés nem jelent rendezést. */
export function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const rawCategory = params.get("category") ?? "";
  const category = isNotificationCategory(rawCategory) ? rawCategory : "";
  const pendingOnly = params.get("history") !== "1";
  const [cursor, setCursor] = useState({ filter: "", before: 0 });
  const filter = `${pendingOnly}:${category}`;
  const before = cursor.filter === filter ? cursor.before : 0;
  const setBefore = (value: number) => setCursor({ filter, before: value });
  const setPendingOnly = (value: boolean) => setParams(value ? {} : { history: "1" });
  const { data, isLoading, error, refetch } = useNotifications(before, pendingOnly, category);
  const action = useNotificationAction();
  const navigate = useNavigate();

  if (isLoading) return <LoadingPage label="Értesítések betöltése…" />;
  if (error || !data) return <ErrorPanel error={error} onRetry={() => refetch()} />;

  const items = data.notifications;
  const open = (id: number, leadId: number | null, url: string) => {
    action.mutate({ action: "mark_read", id });
    const target = leadId ? `/ugyfelek/${leadId}` : notificationPath(url);
    if (target) navigate(target);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Értesítések</h1>
          <p>Új ügyfelek, átadások, bejegyzések, utánkövetések és emlékeztetők.</p>
        </div>
        <div className="row-wrap">
          {data.unreadCount ? (
            <button
              type="button"
              className="btn"
              onClick={() => action.mutate({ action: "mark_all_read" })}
            >
              <CheckCheck size={15} /> Mind olvasott
            </button>
          ) : null}
          <Link to="/beallitasok" className="btn btn-ghost">
            <SettingsIcon size={15} /> Push-beállítások
          </Link>
        </div>
      </div>

      <div className="filters">
        <label>
          <span className="sr-only">Értesítési kategória</span>
          <select
            className="select"
            aria-label="Értesítési kategória"
            value={category}
            onChange={(event) =>
              setParams(event.target.value ? { category: event.target.value } : {})
            }
          >
            <option value="">Minden kategória</option>
            {notificationCategories.map((value) => (
              <option key={value} value={value}>
                {notificationCategoryLabels[value].title}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="segmented">
          <legend className="sr-only">Szűrés</legend>
          <button
            type="button"
            aria-pressed={!pendingOnly}
            onClick={() => {
              setPendingOnly(false);
              setBefore(0);
            }}
          >
            Összes <span className="seg-count">{data.notifications.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={pendingOnly}
            onClick={() => {
              setPendingOnly(true);
              setBefore(0);
            }}
          >
            Intézendő <span className="seg-count">{data.attentionCount}</span>
          </button>
        </fieldset>
      </div>

      {action.isError ? <p role="alert">{action.error.message}</p> : null}
      <section className="card notification-list" aria-label="Értesítések listája">
        {items.length ? (
          items.map((item) => (
            <div key={item.id} className="notification-list-row">
              <button
                type="button"
                className={item.readAt || item.resolvedAt ? "notification" : "notification unread"}
                onClick={() => open(item.id, item.leadId, item.url)}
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
              {!item.resolvedAt && !isInformationalNotification(item.kind) ? (
                item.requiresResponse ? (
                  <p className="muted">A meghívó részleteinél válaszolj.</p>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={action.isPending}
                    onClick={() => action.mutate({ action: "acknowledge", id: item.id })}
                  >
                    Tudomásul vettem
                  </button>
                )
              ) : null}
            </div>
          ))
        ) : (
          <EmptyState icon={<Inbox size={20} className="muted" />} title="Nincs értesítés">
            {pendingOnly ? "Nincs intézendő értesítés." : "Itt jelennek meg az új események."}
          </EmptyState>
        )}
      </section>
      <div className="row-wrap">
        {before ? (
          <button type="button" className="btn" onClick={() => setBefore(0)}>
            Legfrissebbek
          </button>
        ) : null}
        {data.hasMore && data.nextCursor ? (
          <button type="button" className="btn" onClick={() => setBefore(data.nextCursor ?? 0)}>
            Régebbi értesítések
          </button>
        ) : null}
      </div>
    </>
  );
}
