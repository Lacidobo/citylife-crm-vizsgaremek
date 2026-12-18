import { notificationCategories } from "@crm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Calendar, ChevronRight, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useNotificationAction, useNotifications } from "../api/crm";
import { updateNotificationBadge } from "../lib/notification-badge";
import { listenForCrmReturn } from "../lib/notification-return";
import { notificationCategoryLabels } from "../lib/notification-summary";
import { Modal } from "./Modal";

/** A fresh inbox is checked on each foreground return; routing keeps dismissal intact. */
export function NotificationPopup({ userId }: { userId: string }) {
  const { data, error, refetch } = useNotifications();
  const action = useNotificationAction();
  const navigate = useNavigate();
  const client = useQueryClient();
  useEffect(() => {
    const changed = (event: MessageEvent) => {
      if (event.data?.type === "notifications-changed")
        void client.invalidateQueries({ queryKey: ["notifications"] });
    };
    navigator.serviceWorker?.addEventListener("message", changed);
    return () => navigator.serviceWorker?.removeEventListener("message", changed);
  }, [client]);
  const [open, setOpen] = useState(false);
  const handled = useRef(false);
  const snoozeSeen = useRef("");
  const seen = useRef(new Set<number>());
  const checkingReturn = useRef(false);
  const [returnCheck, setReturnCheck] = useState(0);
  const current = data?.userId === userId ? data : undefined;

  useEffect(() => {
    let disposed = false;
    let generation = 0;
    const stop = listenForCrmReturn(() => {
      const request = ++generation;
      checkingReturn.current = true;
      setOpen(false);
      // Share any focus-triggered request already in flight instead of cancelling it.
      void refetch({ cancelRefetch: false }).then(
        (result) => {
          if (disposed || request !== generation) return;
          checkingReturn.current = false;
          if (document.visibilityState !== "visible") return;
          if (result.isError || result.data?.userId !== userId) return;
          handled.current = false;
          // Even an unchanged query result must re-evaluate the popup after returning.
          setReturnCheck((value) => value + 1);
        },
        () => {
          if (!disposed && request === generation) checkingReturn.current = false;
        },
      );
    });
    return () => {
      disposed = true;
      stop();
    };
  }, [refetch, userId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: an unchanged inbox must be rechecked after a completed return check
  useEffect(() => {
    if (!current || error) {
      setOpen(false);
      return;
    }
    if (checkingReturn.current || document.visibilityState !== "visible") return;
    void updateNotificationBadge(current.attentionCount);
    if (!current.popupEligible) {
      setOpen(false);
      if (current.snoozedUntil > current.serverNow) snoozeSeen.current = current.snoozedUntil;
      return;
    }
    if (!handled.current || (snoozeSeen.current && snoozeSeen.current <= current.serverNow)) {
      handled.current = true;
      snoozeSeen.current = "";
      setOpen(true);
    }
  }, [current, error, returnCheck]);

  useEffect(() => {
    if (!open || !current) return;
    const ids = current.pending
      .filter((item) => !item.readAt && !seen.current.has(item.id))
      .map((item) => item.id);
    if (ids.length) {
      for (const id of ids) seen.current.add(id);
      action.mutate({ action: "mark_seen", ids });
    }
  }, [open, current, action.mutate]);

  useEffect(
    () => () => {
      void updateNotificationBadge(0);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const resize = () => {
      const style = document.documentElement.style;
      style.setProperty("--notification-viewport", `${viewport?.height ?? window.innerHeight}px`);
      style.setProperty("--notification-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    return () => {
      document.body.style.overflow = previous;
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      document.documentElement.style.removeProperty("--notification-viewport");
      document.documentElement.style.removeProperty("--notification-viewport-top");
    };
  }, [open]);

  if (!current || error) return null;
  return (
    <Modal
      open={open}
      title="Új értesítéseid vannak!"
      className="notification-popup"
      onClose={() => setOpen(false)}
      heading={<img className="notification-logo" src="/city-life-logo.png" alt="City Life" />}
      footer={
        <div className="notification-popup-actions">
          {action.isError ? <p role="alert">A művelet nem sikerült. Próbáld újra.</p> : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setOpen(false);
              navigate("/ertesitesek");
            }}
          >
            Értesítések megnyitása
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: "snooze" }, { onSuccess: () => setOpen(false) })}
          >
            Később emlékeztess (30 perc múlva)
          </button>
        </div>
      }
    >
      <div className="notification-announcement">
        <span className="notification-announcement-icon" aria-hidden="true">
          <Bell />
          <i />
        </span>
        <div>
          <h2>Új értesítéseid vannak!</h2>
          <p>{current.attentionCount} figyelmet igénylő esemény vár rád a CRM-ben.</p>
        </div>
      </div>
      <div className="notification-popup-list">
        {notificationCategories.map((category) => {
          const count = current.summary.find((group) => group.category === category)?.count ?? 0;
          if (!count) return null;
          const presentation = notificationCategoryLabels[category];
          const Icon = presentation.tone === "task" ? CircleCheck : Calendar;
          return (
            <button
              type="button"
              className="notification-popup-item"
              key={category}
              onClick={() => {
                setOpen(false);
                navigate(`/ertesitesek?category=${category}`);
              }}
            >
              <span className={`notification-event-icon ${presentation.tone}`} aria-hidden="true">
                <Icon />
              </span>
              <span className="notification-event-copy">
                <span className="notification-event-heading">
                  <b>
                    {count} {presentation.counted}
                  </b>
                  <span className={`notification-event-status ${presentation.tone}`}>
                    {presentation.status}
                  </span>
                </span>
                <span className="notification-event-description">{presentation.description}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
