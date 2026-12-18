import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);
const eventId = "123e4567-e89b-42d3-a456-426614174000";
const input = (leadId?: number) => ({
  title: "Ügyfél időpont egyeztetés",
  eventId,
  localStart: "2030-11-12T14:00",
  durationMinutes: "45",
  reminders: "[60,15]",
  ...(leadId ? { leadId: String(leadId) } : {}),
});
const form = (user: string, fields: Record<string, string>) =>
  app.request(
    "http://localhost/api/customer-calendar",
    {
      method: "POST",
      headers: {
        Cookie: `__crm_synthetic_user=${user}`,
        Origin: "http://localhost",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(fields),
    },
    { ...env, CRM_BOSS_ID: "admin1" },
  );
async function lead() {
  const r = await post("sales1", {
    action: "create_lead",
    name: "Naptár Ügyfél",
    phone: "+36301112222",
  });
  return ((await r.json()) as { leads: { id: number }[] }).leads[0]!.id;
}
const work = async (user: string) =>
  (await (
    await call("/api/work?from=2030-11-11T00:00:00Z&to=2030-11-14T00:00:00Z", user, {
      env: { CRM_BOSS_ID: "admin1" },
    })
  ).json()) as {
    events: {
      id: number;
      title: string;
      customerEvent?: boolean;
      customerLeadId?: number;
      revision: number;
      status: string;
      localStart: string;
    }[];
  };

describe("karton naptáresemény mentése", () => {
  it("a Google- és eszköznaptár előkészítése előtt ment a CRM-be, és a naptári időablakban visszaadja", async () => {
    const id = await lead();
    const response = await form("sales1", { ...input(id), target: "google" });
    expect(response.status).toBe(200);
    expect(new URL(((await response.json()) as { url: string }).url).hostname).toBe(
      "calendar.google.com",
    );
    const events = (await work("sales1")).events;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: input().title,
      customerEvent: true,
      customerLeadId: id,
      localStart: "2030-11-12T14:00",
    });
    expect((await work("sales2")).events).toEqual([]);
    const apple = await form("sales1", { ...input(id), target: "apple" });
    expect(apple.status).toBe(200);
    const url = ((await apple.json()) as { url: string }).url;
    const ics = await call(url, "sales1");
    expect(ics.headers.get("Content-Disposition")).toMatch(/^inline;/);
    expect(await ics.text()).toContain("SUMMARY:Ügyfél időpont egyeztetés");
    expect((await work("sales1")).events).toHaveLength(1);
  });
  it("csak CRM-mentés, frissítés és egyidejű újrapróbálás sem dupláz", async () => {
    const id = await lead();
    const responses = await Promise.all([
      form("sales1", { ...input(id), target: "crm" }),
      form("sales1", { ...input(id), target: "crm" }),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    const first = (await responses[0]!.json()) as { appointmentId: number; saved: boolean };
    const second = (await responses[1]!.json()) as { appointmentId: number };
    expect(first.saved).toBe(true);
    expect(first.appointmentId).toBe(second.appointmentId);
    expect((await work("sales1")).events).toHaveLength(1);
    expect((await work("sales1")).events[0]!.id).toBe(first.appointmentId);
  });
  it("ügyfél nélkül is saját CRM-esemény készül; érvénytelen vagy idegen kartonhoz nem ment", async () => {
    const id = await lead();
    expect((await form("sales2", { ...input(id), target: "crm" })).status).toBe(404);
    expect((await form("sales1", { ...input(id), title: "", target: "crm" })).status).toBe(400);
    expect((await work("sales1")).events).toEqual([]);
    expect((await form("sales1", { ...input(), target: "crm" })).status).toBe(200);
    expect((await work("sales1")).events[0]).toMatchObject({
      customerEvent: true,
      customerLeadId: null,
    });
  });
  it("az elmentett esemény saját tulajdonosa szerkesztheti és lemondhatja partner választása nélkül", async () => {
    const id = await lead();
    await form("sales1", { ...input(id), target: "crm" });
    const event = (await work("sales1")).events[0]!;
    const edit = {
      action: "update",
      type: "event",
      id: event.id,
      revision: event.revision,
      title: "Javított esemény",
      localStart: "2030-11-12T15:00",
      duration: 1440,
      location: "Iroda",
      eventType: "meeting",
      notes: "Jegyzet",
    };
    expect((await call("/api/work", "sales2", { body: edit })).status).toBe(404);
    expect((await call("/api/work", "sales1", { body: edit })).status).toBe(200);
    const updated = (await work("sales1")).events[0]!;
    expect(updated.title).toBe("Javított esemény");
    expect((await form("sales1", { ...input(id), target: "google" })).status).toBe(409);
    expect(
      (
        await call("/api/work", "sales1", {
          body: {
            action: "status",
            type: "event",
            id: event.id,
            revision: updated.revision,
            status: "cancelled",
          },
        })
      ).status,
    ).toBe(200);
    expect((await work("sales1")).events[0]!.status).toBe("cancelled");
    expect((await work("sales1")).events).toHaveLength(1);
  });
  it("a megosztott ügyfél korábbi idegen admin-eseménye nem kerül át másik munkatérbe", async () => {
    const id = await lead();
    await env.DB.prepare("UPDATE crm_users SET role='admin' WHERE id='sales2'").run();
    expect((await form("sales2", { ...input(id), target: "crm" })).status).toBe(200);
    const event = (await work("sales2")).events[0]!;
    expect(event).toBeDefined();
    expect(
      (
        await call(`/api/customer-sharing/${id}`, "admin1", {
          env: { CRM_BOSS_ID: "admin1" },
          body: { ownerId: "sales2" },
        })
      ).status,
    ).toBe(200);
    expect((await work("sales2")).events).toEqual([]);
    expect(
      (
        await call("/api/work", "sales2", {
          env: { CRM_BOSS_ID: "admin1" },
          body: {
            action: "status",
            type: "event",
            id: event.id,
            revision: event.revision,
            status: "cancelled",
          },
        })
      ).status,
    ).toBe(404);
    expect((await work("sales1")).events).toEqual([]);
    expect((await form("sales2", { ...input(id), target: "apple" })).status).toBe(404);
  });
  it("ugyanaz a mentési azonosító eltérő tartalommal nem írhat felül eseményt", async () => {
    const id = await lead();
    await form("sales1", { ...input(id), target: "crm" });
    expect(
      (await form("sales1", { ...input(id), title: "Másik tartalom", target: "crm" })).status,
    ).toBe(409);
    expect((await work("sales1")).events[0]!.title).toBe(input().title);
    const row = await env.DB.prepare(
      "SELECT calendar_reminders_json FROM crm_appointments WHERE calendar_event_key=?",
    )
      .bind(eventId)
      .first<{ calendar_reminders_json: string }>();
    expect(JSON.parse(row!.calendar_reminders_json)).toEqual([60, 15]);
  });
});
