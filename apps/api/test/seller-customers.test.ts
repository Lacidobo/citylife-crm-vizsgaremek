import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, post, resetAll } from "./helpers";

type Snapshot = {
  leads: {
    id: number;
    name: string;
    customerRole: string;
    sellerDetails: string;
    searchCityLife: boolean;
    searchPrivate: boolean;
    propertyType: string;
    city: string;
    status: string;
    buyerDeal: string;
  }[];
  notes: { leadId: number; body: string }[];
  created?: { leadId: number; freshPropertyId: number | null; freshWarning: string };
};

const fresh = {
  CRM_FEATURE_FLAGS: JSON.stringify({
    fresh_meat: { enabled: true, userIds: ["sales1"], notifications: "preview" },
  }),
};

const sellerBody = (over: Record<string, unknown> = {}) => ({
  action: "create_lead",
  role: "seller",
  name: "Eladó Erzsébet",
  phone: "06 30 555 1234",
  email: "erzsi@example.test",
  // A vevői mezőket eladónál figyelmen kívül hagyjuk.
  propertyType: "Telek",
  city: "Budapest",
  seller: {
    propertyType: "lakas",
    city: "Debrecen",
    district: "Belváros",
    address: "Piac utca 1.",
    askingPrice: "54,9",
    area: "62",
    rooms: "3",
    condition: "Felújított",
    freshMeat: false,
  },
  ...over,
});

const createSeller = (body: Record<string, unknown>, extraEnv?: Record<string, unknown>) =>
  call("/api/crm", "sales1", { body, env: extraEnv });

beforeEach(resetAll);

describe("eladó ügyfél rögzítése", () => {
  it("eladói szerepkörrel, keresési igény nélkül, az eladó ingatlan adataival menti", async () => {
    const response = await createSeller(sellerBody());
    expect(response.status).toBe(201);
    const snapshot = (await response.json()) as Snapshot;
    const created = snapshot.leads.find((l) => l.id === snapshot.created?.leadId);
    expect(created).toMatchObject({
      name: "Eladó Erzsébet",
      customerRole: "seller",
      searchCityLife: false,
      searchPrivate: false,
      propertyType: "",
      city: "",
    });
    expect(JSON.parse(created?.sellerDetails ?? "{}")).toMatchObject({
      propertyType: "Lakás",
      city: "Debrecen",
      askingPrice: "54,9",
      freshMeat: false,
    });
    const role = await env.DB.prepare("SELECT * FROM crm_customer_roles WHERE lead_id=?")
      .bind(created?.id)
      .first();
    expect(role).toMatchObject({ seller: 1, buyer: 0, buying_ready: 0 });
    expect(snapshot.notes.some((n) => n.body.includes("rögzítette az eladót"))).toBe(true);
  });

  it("az eladó ingatlan típusa és települése kötelező", async () => {
    const response = await createSeller(
      sellerBody({ seller: { propertyType: "", city: "Debrecen" } }),
    );
    expect(response.status).toBe(400);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_leads").first("n")).toBe(0);
  });

  it("a vevő továbbra is igénnyel és keresési forrással jön létre", async () => {
    const response = await post("sales1", {
      action: "create_lead",
      name: "Vevő Viktor",
      propertyType: "Lakás",
      city: "Debrecen",
    });
    const snapshot = (await response.json()) as Snapshot;
    expect(snapshot.leads[0]).toMatchObject({
      customerRole: "buyer",
      sellerDetails: "",
      searchCityLife: true,
    });
  });

  it("van Fresh Meat-je + Fresh hozzáférés: piszkozat ingatlan az eladóhoz kapcsolva", async () => {
    const response = await createSeller(
      sellerBody({ seller: { ...sellerBody().seller, freshMeat: true } }),
      fresh,
    );
    expect(response.status).toBe(201);
    const { created } = (await response.json()) as Snapshot;
    expect(created?.freshWarning).toBe("");
    expect(created?.freshPropertyId).toBeGreaterThan(0);
    const link = await env.DB.prepare("SELECT lead_id FROM crm_fresh_sellers WHERE property_id=?")
      .bind(created?.freshPropertyId)
      .first("lead_id");
    expect(link).toBe(created?.leadId);
    const property = await env.DB.prepare(
      "SELECT status,owner_id,data_json FROM crm_fresh_properties WHERE id=?",
    )
      .bind(created?.freshPropertyId)
      .first<{ status: string; owner_id: string; data_json: string }>();
    expect(property?.status).toBe("draft");
    expect(property?.owner_id).toBe("sales1");
    expect(JSON.parse(property?.data_json ?? "{}")).toMatchObject({
      propertyType: "Lakás",
      city: "Debrecen",
      price: 54.9,
      rooms: 3,
    });
    // Nem jön létre második ügyfél a tulajdonosi kapcsoláskor.
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_leads").first("n")).toBe(1);
  });

  it("van Fresh Meat-je, de nincs Fresh hozzáférés: az eladó mentve, figyelmeztetéssel", async () => {
    const response = await createSeller(
      sellerBody({ seller: { ...sellerBody().seller, freshMeat: true } }),
    );
    expect(response.status).toBe(201);
    const { created, leads } = (await response.json()) as Snapshot;
    expect(created?.freshPropertyId).toBeNull();
    expect(created?.freshWarning).toMatch(/Fresh Meat nincs bekapcsolva/);
    expect(JSON.parse(leads[0]?.sellerDetails ?? "{}").freshMeat).toBe(true);
  });
});

describe("eladó a kartonon", () => {
  async function seller() {
    const response = await createSeller(sellerBody());
    return ((await response.json()) as Snapshot).created?.leadId as number;
  }

  it("a státusz-gombok eladónál is működnek, a vevői igény módosítása nem", async () => {
    const leadId = await seller();
    const status = await post("sales1", { action: "update_lead", leadId, status: "viewing" });
    expect(status.status).toBe(200);
    const demand = await post("sales1", { action: "update_lead", leadId, minArea: "50" });
    expect(demand.status).toBe(409);
  });

  it("az eladó ingatlan szerkeszthető; utólagos Fresh Meat igen piszkozatot hoz létre", async () => {
    const leadId = await seller();
    const response = await call("/api/crm", "sales1", {
      body: {
        action: "update_seller_details",
        leadId,
        seller: { ...sellerBody().seller, askingPrice: "59", freshMeat: true },
      },
      env: fresh,
    });
    expect(response.status).toBe(200);
    const snapshot = (await response.json()) as Snapshot;
    expect(JSON.parse(snapshot.leads[0]?.sellerDetails ?? "{}").askingPrice).toBe("59");
    expect(snapshot.created?.freshPropertyId).toBeGreaterThan(0);
  });

  it("vevőnél nincs eladói adat szerkesztés", async () => {
    const created = await post("sales1", { action: "create_lead", name: "Vevő Viktor" });
    const leadId = ((await created.json()) as Snapshot).leads[0]?.id;
    const response = await post("sales1", {
      action: "update_seller_details",
      leadId,
      seller: sellerBody().seller,
    });
    expect(response.status).toBe(409);
  });

  it("vevő is: a szerepkör bővül, utána a keresési igény menthető", async () => {
    const leadId = await seller();
    const add = await post("sales1", { action: "add_buyer_role", leadId });
    const snapshot = (await add.json()) as Snapshot;
    expect(snapshot.leads[0]?.customerRole).toBe("both");
    const demand = await post("sales1", {
      action: "update_lead",
      leadId,
      propertyType: "Ház",
      city: "Debrecen",
      maxBudget: "80",
    });
    expect(demand.status).toBe(200);
    const role = await env.DB.prepare(
      "SELECT buyer,buying_ready FROM crm_customer_roles WHERE lead_id=?",
    )
      .bind(leadId)
      .first();
    expect(role).toMatchObject({ buyer: 1, buying_ready: 1 });
  });

  it("más kolléga eladóját nem szerkesztheti", async () => {
    const leadId = await seller();
    const response = await post("sales2", { action: "add_buyer_role", leadId });
    expect(response.status).toBe(403);
  });
});

describe("szerepkör-váltás a kartonról", () => {
  const roleRow = (leadId: number) =>
    env.DB.prepare("SELECT seller,buyer,buying_ready FROM crm_customer_roles WHERE lead_id=?")
      .bind(leadId)
      .first();
  const setRole = (leadId: number, role: string, extra: Record<string, unknown> = {}) =>
    post("sales1", { action: "set_customer_role", leadId, role, ...extra });

  async function buyer() {
    const created = await post("sales1", {
      action: "create_lead",
      name: "Vevő Viktor",
      propertyType: "Lakás",
      city: "Debrecen",
      maxBudget: "60",
    });
    return ((await created.json()) as Snapshot).leads[0]?.id as number;
  }

  it("vevőből eladó + vevő: az eladó adataival, a vevői igény érintetlen", async () => {
    const leadId = await buyer();
    const response = await setRole(leadId, "both", { seller: sellerBody().seller });
    expect(response.status).toBe(200);
    const snapshot = (await response.json()) as Snapshot;
    const lead = snapshot.leads.find((l) => l.id === leadId);
    expect(lead).toMatchObject({ customerRole: "both", propertyType: "Lakás", city: "Debrecen" });
    expect(JSON.parse(lead?.sellerDetails ?? "{}").city).toBe("Debrecen");
    expect(await roleRow(leadId)).toMatchObject({ seller: 1, buyer: 1, buying_ready: 1 });
    expect(snapshot.notes.some((n) => n.body.includes("vevő → eladó + vevő"))).toBe(true);
  });

  it("vevőből eladó az eladó ingatlan adatai nélkül is menthető, később pótolható", async () => {
    const leadId = await buyer();
    const response = await setRole(leadId, "both");
    expect(response.status).toBe(200);
    const lead = ((await response.json()) as Snapshot).leads.find((l) => l.id === leadId);
    expect(lead).toMatchObject({ customerRole: "both", propertyType: "Lakás" });
    expect(lead?.sellerDetails || null).toBeNull();
    expect(await roleRow(leadId)).toMatchObject({ seller: 1, buyer: 1 });
    const later = await post("sales1", {
      action: "update_seller_details",
      leadId,
      seller: sellerBody().seller,
    });
    expect(later.status).toBe(200);
    const updated = ((await later.json()) as Snapshot).leads.find((l) => l.id === leadId);
    expect(JSON.parse(updated?.sellerDetails ?? "{}").city).toBe("Debrecen");
  });

  it("hiányos eladó adat (típus nélkül) küldve továbbra is elutasítva", async () => {
    const leadId = await buyer();
    const response = await setRole(leadId, "seller", {
      seller: { ...sellerBody().seller, propertyType: "" },
    });
    expect(response.status).toBe(400);
  });

  it("vevőből csak eladó: a keresés leáll, visszaváltásnál az igény és az eladó adat is megvan", async () => {
    const leadId = await buyer();
    await setRole(leadId, "seller", { seller: sellerBody().seller });
    expect(await roleRow(leadId)).toMatchObject({ seller: 1, buyer: 0, buying_ready: 0 });
    const demand = await post("sales1", { action: "update_lead", leadId, minArea: "50" });
    expect(demand.status).toBe(409);

    const back = await setRole(leadId, "buyer");
    const lead = ((await back.json()) as Snapshot).leads.find((l) => l.id === leadId);
    expect(lead).toMatchObject({ customerRole: "buyer", city: "Debrecen" });
    expect(JSON.parse(lead?.sellerDetails ?? "{}").city).toBe("Debrecen");
    expect(await roleRow(leadId)).toMatchObject({ seller: 0, buyer: 1, buying_ready: 1 });

    // Újra eladóvá a tárolt adatokkal, külön kitöltés nélkül.
    expect((await setRole(leadId, "seller")).status).toBe(200);
  });

  it("eladóból vevő: City Life keresés bekapcsol, az igény kitöltéséig nem kész", async () => {
    const created = await createSeller(sellerBody());
    const leadId = ((await created.json()) as Snapshot).created?.leadId as number;
    const response = await setRole(leadId, "buyer");
    const lead = ((await response.json()) as Snapshot).leads.find((l) => l.id === leadId);
    expect(lead).toMatchObject({ customerRole: "buyer", searchCityLife: true });
    expect(await roleRow(leadId)).toMatchObject({ seller: 0, buyer: 1, buying_ready: 0 });
  });

  it("eladóvá váláskor Fresh Meat igennél piszkozat jön létre", async () => {
    const leadId = await buyer();
    const response = await call("/api/crm", "sales1", {
      body: {
        action: "set_customer_role",
        leadId,
        role: "seller",
        seller: { ...sellerBody().seller, freshMeat: true },
      },
      env: fresh,
    });
    expect(((await response.json()) as Snapshot).created?.freshPropertyId).toBeGreaterThan(0);
  });

  it("ismeretlen szerepkör és más kolléga ügyfele elutasítva", async () => {
    const leadId = await buyer();
    expect((await setRole(leadId, "tulaj")).status).toBe(400);
    const other = await post("sales2", { action: "set_customer_role", leadId, role: "both" });
    expect(other.status).toBe(403);
  });
});

describe("venni vagy bérelni, eladni vagy bérbe adni", () => {
  it("bérlő vevő: forrás nélkül menthető, az automatikus keresés nem fut, kézi igény-módosítás igen", async () => {
    const created = await post("sales1", {
      action: "create_lead",
      name: "Bérlő Béla",
      buyerDeal: "rent",
      propertyType: "Lakás",
      city: "Debrecen",
      maxBudget: "250",
      searchCityLife: false,
      searchPrivate: false,
    });
    expect(created.status).toBe(201);
    const snapshot = (await created.json()) as Snapshot;
    const lead = snapshot.leads.find((l) => l.id === snapshot.created?.leadId);
    expect(lead?.buyerDeal).toBe("rent");
    const search = await post("sales1", { action: "search_city_life", leadId: lead?.id });
    expect(search.status).toBe(409);
    expect(((await search.json()) as { error: string }).error).toContain("Bérlést");
    const update = await post("sales1", { action: "update_lead", leadId: lead?.id, minArea: "40" });
    expect(update.status).toBe(200);
  });

  it("vevőből bérlő és vissza: venni szándéknál újra kell keresési forrás", async () => {
    const created = await post("sales1", { action: "create_lead", name: "Vevő Vilma" });
    const leadId = ((await created.json()) as Snapshot).leads[0]?.id;
    const toRent = await post("sales1", {
      action: "update_lead",
      leadId,
      buyerDeal: "rent",
      searchCityLife: false,
      searchPrivate: false,
    });
    expect(toRent.status).toBe(200);
    const back = await post("sales1", { action: "update_lead", leadId, buyerDeal: "buy" });
    expect(back.status).toBe(400);
  });

  it("bérbeadó eladó: a dealType megmarad, Fresh Meat bérbeadásnál nincs", async () => {
    const response = await createSeller(
      sellerBody({ seller: { ...sellerBody().seller, dealType: "rent", freshMeat: true } }),
      fresh,
    );
    expect(response.status).toBe(201);
    const snapshot = (await response.json()) as Snapshot;
    const lead = snapshot.leads.find((l) => l.id === snapshot.created?.leadId);
    expect(JSON.parse(lead?.sellerDetails ?? "{}")).toMatchObject({
      dealType: "rent",
      freshMeat: false,
    });
    expect(snapshot.created?.freshPropertyId).toBeNull();
  });
});
