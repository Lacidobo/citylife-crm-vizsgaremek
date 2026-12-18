import { describe, expect, it } from "vitest";
import type { AppNotification } from "../api/types";
import { notificationPresentation, notificationTime } from "./notification-presentation";

const now = "2026-11-13T07:00:00Z";
const notification = (values: Partial<AppNotification> = {}): AppNotification => ({
  id: 1,
  userId: "u1",
  kind: "office_booking",
  title: "Új irodai időpontkérés",
  body: "Egyeztetés",
  url: "/irodafoglalas?booking=x",
  leadId: null,
  actorId: "u2",
  actorName: "Kolléga",
  readAt: "",
  resolvedAt: "",
  pushedAt: "",
  dedupeKey: "office:x:1:u1",
  sourceType: "office_invite",
  sourceId: "x",
  sourceVersion: "1",
  requiresResponse: true,
  eventAt: "2026-11-13T08:00:00Z",
  createdAt: now,
  ...values,
});
const details = {
  endAt: "2026-11-13T09:00:00Z",
  location: "Iroda – Tárgyaló",
  topic: "Egyeztetés",
  participantNames: ["A", "B", "C", "D"],
};

describe("approved notification presentation", () => {
  it("uses the actual meeting range in Budapest time", () => {
    expect(notificationTime(notification({ eventDetails: details }), now)).toBe(
      "Ma, 09:00 – 10:00",
    );
  });
  it("does not invent an end time when it was not supplied", () => {
    expect(notificationTime(notification(), now)).toBe("Ma, 09:00");
  });
  it("does not invent a time for a date-only follow-up and uses the server day", () => {
    expect(notificationTime(notification({ eventAt: "2026-11-13" }), "2026-11-12T23:30:00Z")).toBe(
      "Ma esedékes",
    );
    expect(
      notificationTime(
        notification({ kind: "task_due", sourceType: "followup", eventAt: "2026-11-13T13:00:00Z" }),
        now,
      ),
    ).toBe("Ma, 14:00-ig");
  });
  it("presents an invitation with live location and participant count", () => {
    expect(notificationPresentation(notification({ eventDetails: details }), now)).toMatchObject({
      title: "Közös meeting",
      status: "Meghívó",
      tone: "invitation",
      description: "Iroda – Tárgyaló (4 résztvevő)",
    });
  });
  it("distinguishes tasks, overdue tasks and confirmed office events", () => {
    expect(
      notificationPresentation(
        notification({ kind: "task_due", sourceType: "followup", eventAt: "2026-11-13" }),
        now,
      ),
    ).toMatchObject({ title: "Feladat", status: "Határidős", tone: "task" });
    expect(
      notificationPresentation(
        notification({ kind: "task_due", sourceType: "followup", eventAt: "2026-11-12" }),
        now,
      ).status,
    ).toBe("Lejárt");
    expect(
      notificationPresentation(
        notification({ sourceType: "office_today", requiresResponse: false }),
        now,
      ),
    ).toMatchObject({ title: "Irodafoglalás", status: "Visszaigazolás", tone: "office" });
  });
  it("keeps cancellation visible in the event description", () => {
    expect(
      notificationPresentation(
        notification({
          sourceType: "office_update",
          requiresResponse: false,
          title: "Irodafoglalás lemondva",
          eventDetails: details,
        }),
        now,
      ).description,
    ).toContain("Irodafoglalás lemondva");
  });
});

it("a pontos feladathatáridőnél Budapest napját és óra–percét mutatja", () => {
  const item = notification({
    kind: "task_due",
    sourceType: "work_task",
    eventAt: "2026-11-12T23:05:00.000Z",
  });
  expect(notificationTime(item, "2026-11-13T08:00:00Z")).toBe("Ma, 00:05-ig");
  expect(notificationPresentation(item, "2026-11-13T08:00:00Z").status).toBe("Határidős");
});
