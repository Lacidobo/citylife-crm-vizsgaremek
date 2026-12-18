import { env } from "cloudflare:workers";
import { localMinute } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);

async function create(extra: Record<string, unknown> = {}) {
  const response = await post("sales1", {
    action: "create_lead",
    name: "Teszt Elek",
    phone: "+36301112222",
    email: "elek@example.test",
    ...extra,
  });
  expect(response.status).toBe(201);
  const data = (await response.json()) as {
    created: { leadId: number };
    leads: { id: number; addressMode: string }[];
  };
  return data;
}
const setMode = (leadId: number, addressMode: unknown, user: string | null = "sales1") =>
  post(user, { action: "set_address_mode", leadId, addressMode });

describe("ügyfél megszólítása", () => {
  it("alapból magázás, új vevőnél és eladónál is menthető tegezés", async () => {
    const formal = await create();
    expect(formal.leads[0]?.addressMode).toBe("formal");
    await resetAll();
    const buyer = await create({ addressMode: "informal" });
    expect(buyer.leads[0]?.addressMode).toBe("informal");
    await resetAll();
    const seller = await create({
      addressMode: "informal",
      role: "seller",
      seller: { propertyType: "Lakás", city: "Debrecen", freshMeat: false },
    });
    expect(seller.leads[0]?.addressMode).toBe("informal");
  });

  it("utólag váltható és naplózott, más kartonadatot nem módosít", async () => {
    const data = await create({ nextFollowUpAt: "2027-01-05", nextFollowUpNote: "Hívni" });
    const id = data.created.leadId;
    expect((await setMode(id, "informal")).status).toBe(200);
    const row = await env.DB.prepare(
      "SELECT address_mode,next_follow_up_at,next_follow_up_note,status FROM crm_leads WHERE id=?",
    )
      .bind(id)
      .first();
    expect(row).toEqual({
      address_mode: "informal",
      next_follow_up_at: "2027-01-05",
      next_follow_up_note: "Hívni",
      status: "open",
    });
    const note = await env.DB.prepare(
      "SELECT body FROM crm_lead_notes WHERE lead_id=? AND kind='edit'",
    )
      .bind(id)
      .first<{ body: string }>();
    expect(note?.body).toBe("Megszólítás: Magázás → Tegezés.");
    expect((await setMode(id, "formal")).status).toBe(200);
    const profile = await post("sales1", {
      action: "update_customer_profile",
      leadId: id,
      name: "Teszt Elek",
      phone: "+36301112222",
      email: "elek@example.test",
      address: "Példa utca",
      addressMode: "informal",
    });
    expect(profile.status).toBe(200);
    const profileData = (await profile.json()) as { leads: { addressMode: string }[] };
    expect(profileData.leads[0]?.addressMode).toBe("informal");
    expect((await setMode(id, "formal")).status).toBe(200);
    const snapshot = (await (await call("/api/crm", "sales1")).json()) as {
      leads: { addressMode: string }[];
    };
    expect(snapshot.leads[0]?.addressMode).toBe("formal");
  });

  it("más ügyfelét nem módosíthatja és hibás érték nem menthető", async () => {
    const data = await create();
    const id = data.created.leadId;
    expect((await setMode(id, "informal", "sales2")).status).toBe(403);
    expect((await setMode(id, "informal", null)).status).toBe(401);
    for (const value of [null, "", "tegez", true]) {
      expect((await setMode(id, value)).status).toBe(400);
    }
    const bad = await post("sales1", {
      action: "create_lead",
      name: "Másik ügyfél",
      addressMode: "invalid",
    });
    expect(bad.status).toBe(400);
    const row = await env.DB.prepare("SELECT address_mode FROM crm_leads WHERE id=?")
      .bind(id)
      .first();
    expect(row).toMatchObject({ address_mode: "formal" });
  });

  it("az ajánlat előkészítése az aktuális megszólítást adja át", async () => {
    const data = await create({ addressMode: "informal" });
    const res = await call(`/api/property-offers?leadId=${data.created.leadId}`, "sales1");
    expect(res.status).toBe(200);
    const offer = (await res.json()) as {
      lead: { addressMode: string };
      template: { body: string };
    };
    expect(offer.lead.addressMode).toBe("informal");
    expect(offer.template.body).toContain("figyelmedbe");
  });

  it("az SMS előkészítése a karton aktuális módját használja", async () => {
    const data = await create();
    const id = data.created.leadId;
    const flags = {
      CRM_FEATURE_FLAGS: JSON.stringify({
        viewing_sms_reminders: { enabled: true, userIds: ["sales1"] },
      }),
    };
    const created = await call("/api/viewing-sms", "sales1", {
      env: flags,
      body: {
        action: "create",
        leadId: id,
        property: "Lakás",
        location: "Példa utca",
        localStart: `${localMinute(Date.now() + 3 * 86_400_000).slice(0, 10)}T14:00`,
        requestId: "11111111-2222-3333-4444-555555555555",
      },
    });
    expect(created.status).toBe(200);
    const first = (await created.json()) as {
      viewing: { id: number; revision: number };
      sms: { text: string };
    };
    expect(first.sms.text).toMatch(/^Tisztelt/);
    await setMode(id, "informal");
    const prepared = await call("/api/viewing-sms", "sales1", {
      env: flags,
      body: {
        action: "prepare",
        kind: "confirmation",
        viewingId: first.viewing.id,
        revision: first.viewing.revision,
      },
    });
    expect(prepared.status).toBe(200);
    expect(((await prepared.json()) as { sms: { text: string } }).sms.text).toMatch(/^Kedves/);
  });

  it("a névnapi köszöntés is a mentett megszólítást használja", async () => {
    const data = await create({ addressMode: "informal" });
    await call("/api/namedays", "sales1", {
      body: {
        action: "preferences",
        leadId: data.created.leadId,
        enabled: true,
        firstName: "Elek",
        monthDay: localMinute(Date.now()).slice(5, 10),
      },
    });
    const response = await call("/api/namedays?settings=1", "sales1");
    const list = (await response.json()) as { customers: { text: string }[] };
    expect(list.customers[0]?.text).toContain("A City Life ingatlanosod");
  });
});
