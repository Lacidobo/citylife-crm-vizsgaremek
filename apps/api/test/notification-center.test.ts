import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { notificationDay, syncNotificationSources } from "../src/services/notification-center";
import { call, resetAll } from "./helpers";

beforeEach(resetAll);
interface Inbox {
  userId: string;
  attentionCount: number;
  summary: { category: string; count: number }[];
  unreadCount: number;
  popupEligible: boolean;
  serverNow: string;
  snoozedUntil: string;
  hasMore: boolean;
  nextCursor: number | null;
  pending: {
    id: number;
    sourceType: string;
    requiresResponse: boolean;
    readAt: string;
    resolvedAt: string;
    title: string;
    eventDetails?: { endAt: string; location: string; topic: string; participantNames: string[] };
  }[];
  notifications: Inbox["pending"];
}
const inbox = async (user = "sales1", query = "") => {
  const response = await call(`/api/notifications${query}`, user);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  return (await response.json()) as Inbox;
};
const action = (user: string, body: Record<string, unknown>) =>
  call("/api/notifications", user, { body });
const shared = async () => {
  const response = await call("/api/office-bookings", "sales1", {
    body: {
      action: "create",
      kind: "shared",
      room: "meeting",
      localStart: "2030-01-07T09:00",
      localEnd: "2030-01-07T10:00",
      topic: "Egyeztetés",
      customerName: "Ügyfél",
      participantIds: ["sales2", "lead-mgr"],
    },
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { booking: { id: string; revision: number } }).booking;
};
const bookingAction = async (
  booking: { id: string; revision: number },
  user: string,
  kind: string,
  extra: Record<string, unknown> = {},
) => {
  const response = await call("/api/office-bookings", user, {
    body: { action: kind, ...booking, ...extra },
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { booking: { id: string; revision: number } }).booking;
};
const lead = async (owner = "sales1", date = "2020-01-01") => {
  const row = await env.DB.prepare(
    "INSERT INTO crm_leads(name,phone,owner_id,owner_name,created_by_id,created_by_name,status,next_follow_up_at) VALUES('Saját feladat','','sales1','Eladó Egy','sales1','Eladó Egy','active',?) RETURNING id",
  )
    .bind(date)
    .first<{ id: number }>();
  if (owner !== "sales1")
    await env.DB.prepare("UPDATE crm_leads SET owner_id=? WHERE id=?").bind(owner, row?.id).run();
  return row?.id;
};

describe("central inbox lifecycle", () => {
  it("no notification means no popup", async () => {
    expect(await inbox()).toMatchObject({ attentionCount: 0, popupEligible: false, pending: [] });
  });
  it("new invitation is private and requires a response", async () => {
    await shared();
    const data = await inbox("sales2");
    expect(data).toMatchObject({
      attentionCount: 1,
      popupEligible: true,
      summary: [{ category: "invitations", count: 1 }],
    });
    expect(data.pending[0]).toMatchObject({ sourceType: "office_invite", requiresResponse: true });
    expect(data.pending[0]?.eventDetails).toEqual({
      endAt: "2030-01-07T09:00:00.000Z",
      location: "Iroda – Tárgyaló",
      topic: "Egyeztetés",
      participantNames: ["Eladó Egy", "Eladó Kettő", "Vezető"],
    });
    expect((await inbox("admin1")).attentionCount).toBe(0);
    expect((await inbox("sales1")).attentionCount).toBe(0);
  });
  it("viewing an invitation does not resolve it or replace acceptance", async () => {
    await shared();
    const id = (await inbox("sales2")).pending[0]?.id;
    await action("sales2", { action: "mark_seen", ids: [id] });
    expect((await inbox("sales2")).pending[0]?.readAt).not.toBe("");
    expect((await inbox("sales2")).attentionCount).toBe(1);
    expect((await action("sales2", { action: "acknowledge", id })).status).toBe(409);
  });
  it("snooze uses exactly 30 server minutes, shared by devices, isolated by user", async () => {
    await shared();
    const before = Date.now();
    await action("sales2", { action: "snooze", until: "2099-01-01", minutes: 999 });
    const device1 = await inbox("sales2"),
      device2 = await inbox("sales2");
    expect(Date.parse(device1.snoozedUntil) - before).toBeGreaterThanOrEqual(1_800_000);
    expect(Date.parse(device1.snoozedUntil) - before).toBeLessThan(1_810_000);
    expect(device1.popupEligible).toBe(false);
    expect(device2.snoozedUntil).toBe(device1.snoozedUntil);
    expect(device2.attentionCount).toBe(1);
    expect((await inbox("lead-mgr")).popupEligible).toBe(true);
    await env.DB.prepare(
      "UPDATE crm_notification_preferences SET snoozed_until='2000-01-01' WHERE user_id='sales2'",
    ).run();
    expect((await inbox("sales2")).popupEligible).toBe(true);
  });
  it("acceptance resolves only that participant, editing starts a fresh approval cycle", async () => {
    let b = await shared();
    b = await bookingAction(b, "sales2", "accept");
    expect((await inbox("sales2")).attentionCount).toBe(0);
    expect((await inbox("lead-mgr")).pending[0]?.requiresResponse).toBe(true);
    expect((await inbox("sales1")).pending[0]?.sourceType).toBe("office_update");
    b = await bookingAction(b, "sales1", "update", {
      kind: "shared",
      room: "meeting",
      localStart: "2030-01-07T11:00",
      localEnd: "2030-01-07T12:00",
      topic: "Egyeztetés",
      customerName: "Ügyfél",
      participantIds: ["sales2", "lead-mgr"],
    });
    expect((await inbox("sales2")).pending).toHaveLength(1);
    expect((await inbox("lead-mgr")).pending).toHaveLength(1);
    expect((await inbox("sales2")).pending[0]?.requiresResponse).toBe(true);
    expect(b.revision).toBe(3);
  });
  it("decline resolves invitations and notifies the organizer", async () => {
    await bookingAction(await shared(), "sales2", "decline");
    expect((await inbox("sales2")).attentionCount).toBe(0);
    const data = await inbox("sales1");
    expect(data.pending[0]?.title).toContain("elutasítva");
    expect((await inbox("lead-mgr")).pending.every((n) => !n.requiresResponse)).toBe(true);
  });
  it("proposal informs the organizer and leaves pending invitations intact", async () => {
    await bookingAction(await shared(), "sales2", "propose", {
      room: "meeting",
      localStart: "2030-01-07T11:00",
      localEnd: "2030-01-07T12:00",
    });
    expect((await inbox("sales1")).pending[0]?.title).toContain("javasoltak");
    expect((await inbox("sales2")).pending[0]?.requiresResponse).toBe(true);
    expect((await inbox("lead-mgr")).pending).toHaveLength(1);
  });
  it("cancellation replaces a pending invitation with an informative notice", async () => {
    await bookingAction(await shared(), "sales1", "cancel");
    const data = await inbox("sales2");
    expect(data.pending).toHaveLength(1);
    expect(data.pending[0]?.requiresResponse).toBe(false);
    expect(data.pending[0]?.title).toContain("lemondva");
  });
  it("acknowledgment is persistent, does not duplicate a source and retains history", async () => {
    await lead();
    const data = await inbox(),
      id = data.pending[0]?.id;
    expect(data.attentionCount).toBe(1);
    expect((await action("sales1", { action: "acknowledge", id })).status).toBe(200);
    const next = await inbox();
    expect(next.attentionCount).toBe(0);
    expect(next.notifications[0]?.resolvedAt).not.toBe("");
    await Promise.all([inbox(), inbox()]);
    expect((await inbox()).notifications).toHaveLength(1);
  });
  it.each(["complete", "delete", "reassign", "reschedule"])(
    "live source %s automatically resolves its reminder",
    async (kind) => {
      const id = await lead();
      await inbox();
      const statement =
        kind === "delete"
          ? "DELETE FROM crm_leads WHERE id=?"
          : kind === "complete"
            ? "UPDATE crm_leads SET status='closed' WHERE id=?"
            : kind === "reassign"
              ? "UPDATE crm_leads SET owner_id='sales2' WHERE id=?"
              : "UPDATE crm_leads SET next_follow_up_at='2099-01-01' WHERE id=?";
      await env.DB.prepare(statement).bind(id).run();
      expect((await inbox()).attentionCount).toBe(0);
    },
  );
  it("an overdue task remains pending after viewing and on another device", async () => {
    await lead();
    const id = (await inbox()).pending[0]?.id;
    await action("sales1", { action: "mark_read", id });
    expect(await inbox()).toMatchObject({ attentionCount: 1, unreadCount: 0, popupEligible: true });
  });
  it("foreign acknowledgments and seen batches cannot mutate another inbox", async () => {
    await shared();
    const id = (await inbox("sales2")).pending[0]?.id;
    expect((await action("sales1", { action: "acknowledge", id })).status).toBe(404);
    await action("sales1", { action: "mark_seen", ids: [id] });
    expect((await inbox("sales2")).pending[0]?.readAt).toBe("");
    expect((await action("sales1", { action: "mark_seen", ids: [-1] })).status).toBe(400);
  });
  it("counts the whole inbox and paginates retained history", async () => {
    await env.DB.batch(
      Array.from({ length: 105 }, (_, i) =>
        env.DB.prepare(
          "INSERT INTO crm_notifications(user_id,kind,title) VALUES('sales1','note',?)",
        ).bind(`N${i}`),
      ),
    );
    const first = await inbox();
    expect(first.attentionCount).toBe(105);
    expect(first.notifications).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    const second = await inbox("sales1", `?before=${first.nextCursor}`);
    expect(second.notifications).toHaveLength(5);
    expect(second.notifications.some((n) => first.notifications.some((f) => f.id === n.id))).toBe(
      false,
    );
  });
  it("uses Budapest boundaries across midnight and DST", () => {
    expect(notificationDay(new Date("2026-07-01T22:30:00Z")).day).toBe("2026-07-02");
    const spring = notificationDay(new Date("2026-03-29T12:00:00Z"));
    expect(Date.parse(spring.to) - Date.parse(spring.from)).toBe(23 * 3600_000);
    const autumn = notificationDay(new Date("2026-10-25T12:00:00Z"));
    expect(Date.parse(autumn.to) - Date.parse(autumn.from)).toBe(25 * 3600_000);
  });
  it("reconciles against a fixed server day idempotently", async () => {
    await lead("sales1", "2026-11-14");
    await syncNotificationSources(env, { id: "sales1" }, new Date("2026-11-13T12:00:00Z"));
    expect(
      (await env.DB.prepare("SELECT count(*) n FROM crm_notifications").first<{ n: number }>())?.n,
    ).toBe(0);
    await syncNotificationSources(env, { id: "sales1" }, new Date("2026-11-14T12:00:00Z"));
    await syncNotificationSources(env, { id: "sales1" }, new Date("2026-11-14T12:00:00Z"));
    expect(
      (await env.DB.prepare("SELECT count(*) n FROM crm_notifications").first<{ n: number }>())?.n,
    ).toBe(1);
  });
  it("calendar and SMS reminders count an appointment once, completion resolves both", async () => {
    const leadId = await lead("sales1", "2099-01-01");
    const { to } = notificationDay();
    const start = new Date(Date.parse(to) - 1000).toISOString();
    const stamp = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO crm_appointments(id,title,start_at) VALUES(1,'Saját megtekintés',?)",
    )
      .bind(start)
      .run();
    await env.DB.prepare(
      "INSERT INTO crm_viewing_sms_appointments(appointment_id,lead_id,responsible_id,recipient_phone,remind_at,creation_id,creation_fingerprint,created_by_id,updated_at) VALUES(1,?,'sales1','+36301234567',?,'test','test','sales1',?)",
    )
      .bind(leadId, stamp, stamp)
      .run();
    const flags = {
      CRM_FEATURE_FLAGS: JSON.stringify({
        viewing_sms_reminders: { enabled: true, userIds: ["sales1"] },
      }),
    };
    const get = async () =>
      (await (await call("/api/notifications", "sales1", { env: flags })).json()) as Inbox;
    expect((await get()).attentionCount).toBe(1);
    await env.DB.prepare(
      "INSERT INTO crm_notifications(user_id,kind,title,dedupe_key) VALUES('sales1','viewing_sms_reminder','SMS','viewing-sms:1:1')",
    ).run();
    const both = await get();
    expect(both.notifications).toHaveLength(2);
    expect(both.pending).toHaveLength(1);
    expect(both.attentionCount).toBe(1);
    expect((await inbox("sales2")).attentionCount).toBe(0);
    await env.DB.prepare("UPDATE crm_appointments SET status='completed' WHERE id=1").run();
    expect((await get()).attentionCount).toBe(0);
    expect((await get()).notifications).toHaveLength(2);
  });
  it("an invitation expires once its existing response window has closed", async () => {
    await shared();
    expect((await inbox("sales2")).attentionCount).toBe(1);
    await syncNotificationSources(env, { id: "sales2" }, new Date("2030-01-07T08:30:00Z"));
    const row = await env.DB.prepare(
      "SELECT resolved_at FROM crm_notifications WHERE user_id='sales2' AND source_type='office_invite'",
    ).first<{ resolved_at: string }>();
    expect(row?.resolved_at).toBe("2030-01-07T08:30:00.000Z");
  });
  it("includes the responsible manager's visible calendar without sending other people's events to admins", async () => {
    const leadId = await lead("sales1", "2099-01-01");
    const { to } = notificationDay();
    const stamp = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO crm_appointments(id,title,start_at) VALUES(1,'Saját megtekintés',?)",
    )
      .bind(new Date(Date.parse(to) - 1000).toISOString())
      .run();
    await env.DB.prepare(
      "INSERT INTO crm_viewing_sms_appointments(appointment_id,lead_id,responsible_id,recipient_phone,remind_at,creation_id,creation_fingerprint,created_by_id,updated_at) VALUES(1,?,'lead-mgr','+36301234567',?,'test','test','lead-mgr',?)",
    )
      .bind(leadId, stamp, stamp)
      .run();
    const flags = {
      CRM_FEATURE_FLAGS: JSON.stringify({
        viewing_sms_reminders: { enabled: true, userIds: ["lead-mgr", "admin1"] },
      }),
    };
    const get = async (user: string) =>
      (await (await call("/api/notifications", user, { env: flags })).json()) as Inbox;
    expect((await get("lead-mgr")).attentionCount).toBe(1);
    expect((await get("admin1")).attentionCount).toBe(0);
    await env.DB.prepare("UPDATE crm_users SET can_view_all=0 WHERE id='lead-mgr'").run();
    expect((await get("lead-mgr")).attentionCount).toBe(0);
  });

  it("the morning task digest does not count the same follow-ups again", async () => {
    await lead();
    await env.DB.prepare(
      "INSERT INTO crm_notifications(user_id,kind,title,url) VALUES('sales1','daily','Mai feladatlista','/ugyfelek?due=1')",
    ).run();
    const result = await inbox();
    expect(result.notifications).toHaveLength(2);
    expect(result.pending).toHaveLength(1);
    expect(result.attentionCount).toBe(1);
    expect(result.unreadCount).toBe(2);
  });
  it("cookies, test pushes and digests remain in history without actionable work", async () => {
    for (const kind of ["fortune_cookie", "test", "daily"]) {
      await env.DB.prepare("INSERT INTO crm_notifications(user_id,kind,title) VALUES('sales1',?,?)")
        .bind(kind, kind)
        .run();
    }
    const result = await inbox();
    expect(result).toMatchObject({
      attentionCount: 0,
      popupEligible: false,
      summary: [],
      pending: [],
    });
    expect(result.notifications).toHaveLength(3);
    expect(result.unreadCount).toBe(3);
    await action("sales1", { action: "mark_all_read" });
    expect((await inbox()).unreadCount).toBe(0);
    expect((await inbox("sales1", "?pending=1")).notifications).toHaveLength(0);
  });
  it("groups the whole inbox beyond the 100-row limit and applies private paginated filters", async () => {
    await lead();
    await lead("sales2");
    await env.DB.batch(
      Array.from({ length: 105 }, (_, i) =>
        env.DB.prepare(
          "INSERT INTO crm_notifications(user_id,kind,title) VALUES('sales1','note',?)",
        ).bind(`N${i}`),
      ),
    );
    const first = await inbox();
    expect(first.attentionCount).toBe(106);
    expect(first.pending).toHaveLength(100);
    expect(first.summary).toEqual(
      expect.arrayContaining([
        { category: "other", count: 105 },
        { category: "overdue", count: 1 },
      ]),
    );
    expect(first.summary.reduce((n, group) => n + group.count, 0)).toBe(first.attentionCount);
    const overdue = await inbox("sales1", "?pending=1&category=overdue");
    expect(overdue.notifications).toHaveLength(1);
    expect(overdue.notifications[0]?.sourceType).toBe("followup");
    const other = await inbox("sales1", "?pending=1&category=other");
    expect(other.notifications).toHaveLength(100);
    expect(
      (await inbox("sales1", `?pending=1&category=other&before=${other.nextCursor}`)).notifications,
    ).toHaveLength(5);
    expect((await inbox("sales2", "?pending=1&category=other")).notifications).toHaveLength(0);
    expect((await call("/api/notifications?category=invalid", "sales1")).status).toBe(400);
  });
  it("separates today's tasks from overdue tasks using Budapest server date", async () => {
    await lead("sales1", notificationDay().day);
    await lead();
    expect((await inbox()).summary).toEqual(
      expect.arrayContaining([
        { category: "tasks", count: 1 },
        { category: "overdue", count: 1 },
      ]),
    );
  });
});
