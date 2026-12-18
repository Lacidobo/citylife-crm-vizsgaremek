import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, post, resetAll } from "./helpers";

const REQ = "11111111-2222-3333-4444-555555555555";
const LINK = "https://ingatlan.com/34000001";

/** Egy elő nem állított, csak a teszthez generált RSA-kulcs PEM-ben (a valódi kulcs sosem kerül a tesztbe). */
async function serviceAccountJson() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = new Uint8Array(
    (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer,
  );
  let binary = "";
  for (const byte of der) binary += String.fromCharCode(byte);
  return JSON.stringify({
    type: "service_account",
    client_email: "mailer@example-project.iam.gserviceaccount.com",
    private_key_id: "kid-1",
    private_key: `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----\n`,
  });
}

const SENDERS = JSON.stringify({ sales1: "Sales1@City-Life.hu" });
let gmailCalls: string[];
let gmailStatus: number;

beforeEach(async () => {
  await resetAll();
  gmailCalls = [];
  gmailStatus = 200;
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = String(input);
    gmailCalls.push(url);
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "tok" });
    if (url.includes("gmail.googleapis.com"))
      return gmailStatus === 200
        ? Response.json({ id: "gmail-1" })
        : new Response("{}", { status: gmailStatus });
    return new Response("{}", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function seedLead(
  email = "Arpad@Example.test",
  name = "Kiss Árpád ügyfél",
  phone = "06 30 123 4567",
) {
  const created = (await (
    await post("sales1", {
      action: "create_lead",
      name,
      phone,
      email,
      propertyType: "csaladi haz",
      city: "Debrecen",
    })
  ).json()) as { leads: { id: number }[] };
  const leadId = created.leads[0]?.id as number;
  const matched = (await (
    await post("sales1", {
      action: "create_match",
      leadId,
      sourceCategory: "private",
      title: "Lakás Józsán",
      url: LINK,
      price: "40 M Ft",
    })
  ).json()) as { matches: { id: number }[] };
  return { leadId, matchId: matched.matches[0]?.id as number };
}

const offerBody = (leadId: number, matchId: number, over: Record<string, unknown> = {}) => ({
  leadId,
  matchIds: [matchId],
  subject: "City Life – ingatlanajánlatok",
  body: `Kedves Árpád!\n\n1. Lakás Józsán\n${LINK}\n\nÜdv`,
  requestId: REQ,
  ...over,
});

const send = async (body: unknown, user = "sales1") => {
  const credential = await serviceAccountJson();
  return call("/api/property-offers", user, {
    body,
    env: { GOOGLE_SERVICE_ACCOUNT_JSON: credential, CRM_MAIL_SENDER_MAP: SENDERS },
  });
};

describe("/api/property-offers", () => {
  it("az admin által mentett cím azonnal feladó lesz az előkészítésben és küldésben", async () => {
    const { leadId, matchId } = await seedLead();
    const saved = await call("/api/admin/users", "admin1", {
      body: {
        action: "update_user",
        userId: "sales1",
        name: "Eladó Egy",
        email: "sales1@example.test",
        role: "sales",
        senderEmail: "  Ajanlat@City-Life.hu  ",
      },
    });
    expect(saved.status).toBe(200);
    const preview = await call(`/api/property-offers?leadId=${leadId}`, "sales1", {
      env: { CRM_MAIL_SENDER_MAP: SENDERS },
    });
    expect((await preview.json()) as { sender: string }).toMatchObject({
      sender: "ajanlat@city-life.hu",
    });
    const result = await send(offerBody(leadId, matchId, { sender: "hamis@city-life.hu" }));
    expect(result.status).toBe(200);
    const row = await env.DB.prepare("SELECT sender FROM crm_email_offers").first();
    expect(row).toMatchObject({ sender: "ajanlat@city-life.hu" });
  });

  it("bejelentkezés nélkül 401", async () => {
    expect((await call("/api/property-offers?leadId=1", null)).status).toBe(401);
  });

  it("az előkészítés megadja a feladót, a sablont és az érvényes linkű ingatlanokat", async () => {
    const { leadId } = await seedLead();
    const res = await call(`/api/property-offers?leadId=${leadId}`, "sales1", {
      env: { CRM_MAIL_SENDER_MAP: SENDERS },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      lead: { name: string };
      sender: string;
      configured: boolean;
      matches: { eligible: boolean; url: string }[];
      template: { subject: string };
    };
    expect(data.lead.name).toBe("Kiss Árpád"); // az „ügyfél” utótag levágva
    expect(data.sender).toBe("sales1@city-life.hu");
    expect(data.configured).toBe(false); // nincs szolgáltatásfiók-kulcs
    expect(data.matches).toEqual([expect.objectContaining({ eligible: true, url: LINK })]);
    expect(data.template.subject).toBe("City Life – ingatlanajánlatok");
  });

  it("más felhasználó ügyfeléhez nincs hozzáférés", async () => {
    const { leadId } = await seedLead();
    expect((await call(`/api/property-offers?leadId=${leadId}`, "sales2")).status).toBe(404);
  });

  it("sikeres küldés: Gmail-hívások, előzményjegyzet, ismétlés nem küld újra", async () => {
    const { leadId, matchId } = await seedLead();
    const first = await send(offerBody(leadId, matchId));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ sent: true });
    expect(gmailCalls.filter((u) => u.includes("gmail.googleapis.com"))).toHaveLength(1);

    const row = await env.DB.prepare(
      "SELECT status, sender, recipient, gmail_message_id FROM crm_email_offers",
    ).first<Record<string, string>>();
    expect(row).toEqual({
      status: "sent",
      sender: "sales1@city-life.hu",
      recipient: "arpad@example.test",
      gmail_message_id: "gmail-1",
    });
    const note = await env.DB.prepare(
      "SELECT body FROM crm_lead_notes WHERE body LIKE 'E-mail-ajánlat elküldve%'",
    ).first<{ body: string }>();
    expect(note?.body).toContain("Lakás Józsán");

    const again = await send(offerBody(leadId, matchId));
    expect(await again.json()).toEqual({ sent: true, duplicate: true });
    expect(gmailCalls.filter((u) => u.includes("gmail.googleapis.com"))).toHaveLength(1);
  });

  it("ugyanazzal az azonosítóval másik levelet nem enged", async () => {
    const { leadId, matchId } = await seedLead();
    await send(offerBody(leadId, matchId));
    const res = await send(offerBody(leadId, matchId, { subject: "Másik tárgy" }));
    expect(res.status).toBe(409);
  });

  it("percenként legfeljebb egy küldés", async () => {
    const { leadId, matchId } = await seedLead();
    await send(offerBody(leadId, matchId));
    const res = await send(
      offerBody(leadId, matchId, { requestId: "22222222-2222-3333-4444-555555555555" }),
    );
    expect(res.status).toBe(429);
  });

  it("hibás kérések: link hiánya a szövegből, nincs feladó, érvénytelen címzett, idegen ingatlan", async () => {
    const { leadId, matchId } = await seedLead();
    const noLink = await send(offerBody(leadId, matchId, { body: "Szia!" }));
    expect(noLink.status).toBe(400);
    expect(((await noLink.json()) as { error: string }).error).toMatch(/linkje/);

    const credential = await serviceAccountJson();
    const noSender = await call("/api/property-offers", "sales1", {
      body: offerBody(leadId, matchId),
      env: { GOOGLE_SERVICE_ACCOUNT_JSON: credential },
    });
    expect(noSender.status).toBe(409); // az example.test cím nem @city-life.hu

    const other = await seedLead("masik@example.test", "Másik Ügyfél", "06 20 765 4321");
    await env.DB.prepare("UPDATE crm_leads SET email = 'nem-email' WHERE id = ?")
      .bind(other.leadId)
      .run();
    expect((await send(offerBody(other.leadId, other.matchId))).status).toBe(400);

    expect((await send(offerBody(leadId, matchId + 999))).status).toBe(400);
    expect(gmailCalls).toHaveLength(0);
  });

  it("hitelesítő kulcs nélkül 503, és nem foglal helyet a napi keretből", async () => {
    const { leadId, matchId } = await seedLead();
    const res = await call("/api/property-offers", "sales1", {
      body: offerBody(leadId, matchId),
      env: { CRM_MAIL_SENDER_MAP: SENDERS },
    });
    expect(res.status).toBe(503);
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_email_offers").first<{ n: number }>())
        ?.n,
    ).toBe(0);
  });

  it("a Gmail elutasítása után a kérés újrapróbálható (retrySafe nem igaz: a hívás már elindult)", async () => {
    const { leadId, matchId } = await seedLead();
    gmailStatus = 500;
    const res = await send(offerBody(leadId, matchId));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { retrySafe: boolean };
    expect(body.retrySafe).toBe(false);
    const row = await env.DB.prepare("SELECT status FROM crm_email_offers").first<{
      status: string;
    }>();
    expect(row?.status).toBe("unknown");
  });

  it("a Google-hitelesítés hibája: a levél nem ment el, újrapróbálható", async () => {
    const { leadId, matchId } = await seedLead();
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "unauthorized_client" }, { status: 401 }),
    );
    const res = await send(offerBody(leadId, matchId));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; retrySafe: boolean };
    expect(body.error).toMatch(/unauthorized_client/);
    expect(body.retrySafe).toBe(true);
  });
});
