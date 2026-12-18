import type { AppNotification } from "../api/types";
import { dateTime } from "./format";

const day = (value: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
const clock = (value: string) =>
  new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));

/** Use real source times. A date-only task never gets an invented time of day. */
export function notificationTime(item: AppNotification, serverNow: string) {
  if (!item.eventAt || !Number.isFinite(Date.parse(item.eventAt))) return dateTime(item.createdAt);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(item.eventAt);
  const eventDay = dateOnly ? item.eventAt : day(item.eventAt);
  const label =
    eventDay === day(serverNow)
      ? "Ma"
      : new Intl.DateTimeFormat("hu-HU", {
          timeZone: "Europe/Budapest",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(item.eventAt));
  if (dateOnly) return `${label} esedékes`;
  if (item.sourceType === "followup" || item.kind === "task_due")
    return `${label}, ${clock(item.eventAt)}-ig`;
  const end = item.eventDetails?.endAt;
  const range =
    end && Number.isFinite(Date.parse(end)) && day(end) === eventDay ? ` – ${clock(end)}` : "";
  return `${label}, ${clock(item.eventAt)}${range}`;
}

export function notificationPresentation(item: AppNotification, serverNow: string) {
  const details = item.eventDetails;
  const invitation = item.sourceType === "office_invite" && item.requiresResponse;
  const office = item.kind === "office_booking" || item.sourceType.startsWith("office_");
  const task = item.sourceType === "followup" || item.kind === "task_due";
  const overdue =
    task &&
    item.eventAt &&
    (/^\d{4}-\d{2}-\d{2}$/.test(item.eventAt) ? item.eventAt : day(item.eventAt)) < day(serverNow);
  const tone = invitation ? "invitation" : office ? "office" : task ? "task" : "calendar";
  const title = invitation
    ? "Közös meeting"
    : office
      ? "Irodafoglalás"
      : task
        ? "Feladat"
        : item.sourceType === "viewing"
          ? "Megtekintés"
          : item.title;
  const status = invitation
    ? "Meghívó"
    : item.sourceType === "office_today"
      ? "Visszaigazolás"
      : office
        ? "Változás"
        : task
          ? overdue
            ? "Lejárt"
            : "Határidős"
          : item.readAt
            ? "Intézendő"
            : "Új";
  const description = details
    ? invitation
      ? `${details.location} (${details.participantNames.length} résztvevő)`
      : `${item.sourceType === "office_update" ? `${item.title} · ` : ""}${details.location} – ${details.topic}`
    : item.body;
  return { title, status, tone, description, invitation };
}
