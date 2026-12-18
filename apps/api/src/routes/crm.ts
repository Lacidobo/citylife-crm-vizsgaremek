import { isBoss } from "../lib/customer-access";
// /api/crm: az ügyfélkezelés (lead) fő végpontja. GET: pillanatkép a felületnek; POST: műveletek
// az `action` mező szerint. A régi route-DIfTwVAm.js viselkedés-azonos portja, azonos hibaüzenetekkel.

import { createDb, tables } from "@crm/db";
import {
  addressModeLabel,
  BOSS_ID,
  buyerDealOf,
  canEditHistoryNote,
  closeReasons,
  dedupePhone,
  defaultFollowUpDate,
  followUpOrDefault,
  isAddressMode,
  isValidEmail,
  isValidMinimumRooms,
  LEAD_STATUSES,
  type LeadCriteria,
  MATCH_SOURCES,
  MATCH_STATUSES,
  MAX_HISTORY_NOTE_LENGTH,
  normalizePropertyType,
  parseSellerDetails,
  pick,
  pickBool,
  profileReady,
  requireFresh,
  type SellerDetails,
  sanitizeSellerDetails,
  sellerNumber,
  subtypeFor,
  trimLower,
} from "@crm/domain";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { backgroundTask } from "../lib/background";
import { SharedCustomerError, updateSharedContacts } from "../services/customer-sharing";
import { duplicateFor, findDuplicateCustomer } from "../services/customers";
import { createFirecrawl, listingKey } from "../services/firecrawl";
import { saveProperty } from "../services/fresh-meat";
import { createSearch } from "../services/ingatlan-search";
import {
  appendNote,
  canSeeLead,
  getLead,
  isStatusOnlyUpdate,
  loadSnapshot,
  scheduleAutomaticFollowUp,
} from "../services/leads";
import { notify } from "../services/notifications";
import { phantomMatchSource } from "../services/phantom";
import { listTeam } from "../services/users";
import type { AppEnv, Viewer } from "../types";

/** Ügyfelet átadni, duplikációt felülírni: a régi rendszerben ez az egyik admin felhasználó kivétele. */

const noStore = { "Cache-Control": "no-store" };
const bad = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status });

/**
 * Új eladó "van Fresh Meat-je" válasza: az eladó ingatlanát Fresh Meat piszkozatként rögzítjük, a frissen
 * létrehozott kartonhoz kapcsolva. Fresh Meat hozzáférés nélkül csak a válasz marad a kartonon.
 */
async function freshForSeller(
  env: AppEnv["Bindings"],
  viewer: Viewer,
  lead: { id: number; name: string; phone: string; email: string },
  seller: SellerDetails,
): Promise<number> {
  try {
    requireFresh(viewer, env, env.CRM_BOSS_ID || BOSS_ID);
  } catch {
    throw new Error(
      "A Fresh Meat nincs bekapcsolva a fiókodban, ezért az ingatlan csak a kartonon szerepel.",
    );
  }
  const rooms = sellerNumber(seller.rooms);
  const { property } = await saveProperty(env, viewer, {
    requestKey: `seller-lead-${lead.id}`,
    sellerChoice: { leadId: lead.id, confirm: true },
    property: {
      propertyType: seller.propertyType,
      propertySubtype: seller.propertySubtype,
      transaction: "sale",
      priceUnit: "million",
      price: sellerNumber(seller.askingPrice),
      area: sellerNumber(seller.area),
      rooms: rooms !== null && Number.isInteger(rooms) ? rooms : null,
      city: seller.city,
      district: seller.district,
      address: seller.address,
      condition: seller.condition,
      sellerName: lead.name,
      sellerPhone: lead.phone,
      sellerEmail: lead.email,
    },
  });
  return Number(property.id);
}

async function sellerRole(DB: D1Database, leadId: number) {
  return DB.prepare("SELECT seller,buyer FROM crm_customer_roles WHERE lead_id=?")
    .bind(leadId)
    .first<{ seller: number; buyer: number }>();
}

/** Az adatbázis-hiba felhasználóbarát szövege. */
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Ismeretlen adatbázis-hiba";
  return message.includes("no such table")
    ? "A CRM adatbázisa még nem frissült. A következő közzététel létrehozza az új ügyfél-táblákat."
    : message;
}

const LEAD_TEXT_FIELDS = [
  "name",
  "phone",
  "email",
  "knownDetails",
  "inquiryReason",
  "propertyType",
  "location",
  "budget",
  "city",
  "district",
  "minBudget",
  "maxBudget",
  "minArea",
  "roomCount",
  "bedroomCount",
  "floorPreference",
  "condition",
  "requiredConditions",
  "preferredConditions",
  "source",
  "nextFollowUpAt",
  "nextFollowUpNote",
] as const;

const MATCH_FIELDS = [
  "reference",
  "url",
  "price",
  "area",
  "location",
  "propertyType",
  "roomCount",
  "floor",
  "condition",
  "basics",
  "notes",
  "listingOwnerName",
] as const;

const SEARCH_ACTIONS = new Set([
  "search_city_life",
  "search_city_life_owners",
  "search_external_source",
]);

const criteriaOf = (lead: typeof tables.crmLeads.$inferSelect): LeadCriteria => lead;

export const crm = new Hono<AppEnv>();

crm.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    if (new URL(c.req.url).searchParams.get("projection") === "viewer") {
      return Response.json({ viewer }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return Response.json(await loadSnapshot(createDb(c.env.DB), viewer), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof SharedCustomerError) return bad(error.status, error.message);
    return bad(500, friendlyError(error));
  }
});

crm.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const body = (await c.req.json()) as Record<string, unknown>;
    const action = pick(body, "action");
    const nowDate = new Date();
    const now = nowDate.toISOString();
    // Csak a keresést használó műveleteknél épül fel.
    let searchClient: ReturnType<typeof createSearch> | undefined;
    const searchService = () =>
      (searchClient ??= createSearch({
        db: c.env.DB,
        firecrawl: createFirecrawl({ apiKey: c.env.FIRECRAWL_API_KEY ?? "" }),
      }));
    const search = new Proxy({} as ReturnType<typeof createSearch>, {
      get: (_, key) => searchService()[key as keyof ReturnType<typeof createSearch>],
    });
    const snapshot = async (status = 200) =>
      Response.json(await loadSnapshot(db, viewer), { status });
    const tell = (input: Parameters<typeof notify>[2]) =>
      notify(c.env, db, input, fetch, backgroundTask(c));

    if (action === "create_lead") {
      const addressMode = body.addressMode === undefined ? "formal" : body.addressMode;
      if (!isAddressMode(addressMode)) return bad(400, "Érvénytelen megszólítás.");
      const name = pick(body, "name");
      if (!name) return bad(400, "A név megadása kötelező.");
      const phone = dedupePhone(pick(body, "phone"));
      const email = pick(body, "email").toLowerCase();
      const duplicates = await findDuplicateCustomer(db, { name, phone, email });
      if (duplicates.strong) {
        return bad(409, "Ez az ügyfél már szerepel a rendszerben. Kérd a BOSS-t a megosztásra.", {
          code: "duplicate",
          duplicate: duplicateFor(viewer, duplicates.strong),
          canRequestSharing: true,
        });
      }
      // Eladónál nincs keresési igény: az eladó ingatlan adatai a seller_details-be kerülnek.
      const seller = body.role === "seller" ? sanitizeSellerDetails(body.seller) : null;
      if (seller && (!seller.propertyType || !seller.city))
        return bad(400, "Az eladó ingatlan típusa és települése kötelező.");
      const searchCityLife = !seller && pickBool(body, "searchCityLife", true);
      const searchPrivate = !seller && pickBool(body, "searchPrivate");
      // Bérlőnél nincs automatikus keresés (a források eladó ingatlanokat adnak), így forrás sem kell.
      const buyerDeal = seller ? "buy" : buyerDealOf(body.buyerDeal);
      if (!seller && !isValidMinimumRooms(body.roomCount))
        return bad(400, "A minimum szobaszám egész szám legyen.");
      const buyerField = (key: string) => (seller ? "" : pick(body, key));
      const rawType = buyerField("propertyType");
      const propertyType = normalizePropertyType(rawType);
      const propertySubtype = subtypeFor(propertyType, buyerField("propertySubtype") || rawType);
      if (!seller && buyerDeal === "buy" && !searchCityLife && !searchPrivate)
        return bad(400, "Válassz legalább egy keresési forrást.");
      const requestedOwner = pick(body, "ownerId", viewer.id);
      const owner = (await listTeam(db)).find((member) => member.id === requestedOwner);
      if (!viewer.canReassign && requestedOwner !== viewer.id)
        return bad(
          403,
          "Ügyfelet másik kollégához csak átadási jogosultsággal rendelkező munkatárs rendelhet.",
        );
      const ownerId = owner?.id ?? viewer.id;
      const ownerName = owner?.name ?? viewer.name;
      const [lead] = await db
        .insert(tables.crmLeads)
        .values({
          name,
          phone,
          email,
          addressMode,
          knownDetails: pick(body, "knownDetails"),
          inquiryReason: pick(body, "inquiryReason"),
          propertyType,
          propertySubtype,
          location: buyerField("location"),
          budget: buyerField("budget"),
          city: buyerField("city"),
          district: buyerField("district"),
          minBudget: buyerField("minBudget"),
          maxBudget: buyerField("maxBudget"),
          minArea: buyerField("minArea"),
          roomCount: buyerField("roomCount"),
          livingRoomRequired: !seller && pickBool(body, "livingRoomRequired"),
          bedroomCount: buyerField("bedroomCount"),
          floorPreference: buyerField("floorPreference"),
          elevatorRequired: !seller && pickBool(body, "elevatorRequired"),
          balconyRequired: !seller && pickBool(body, "balconyRequired"),
          condition: buyerField("condition"),
          requiredConditions: buyerField("requiredConditions"),
          preferredConditions: buyerField("preferredConditions"),
          searchCityLife,
          searchPrivate,
          searchCompetitor: false,
          sellerDetails: seller ? JSON.stringify(seller) : "",
          buyerDeal,
          source: pick(body, "source", "Telefonos érdeklődés"),
          status: "open",
          ownerId,
          ownerName,
          createdById: viewer.id,
          createdByName: viewer.name,
          nextFollowUpAt: followUpOrDefault(pick(body, "nextFollowUpAt"), now),
          nextFollowUpNote: pick(body, "nextFollowUpNote"),
          updatedAt: now,
        })
        .returning();
      if (!lead) return bad(500, "Az ügyfél mentése nem sikerült.");
      await appendNote(
        db,
        {
          leadId: lead.id,
          kind: "created",
          body: `${viewer.name} rögzítette az ${seller ? "eladót" : "ügyfelet"}${ownerName === viewer.name ? "" : `, felelős: ${ownerName}`}.`,
        },
        viewer,
        now,
      );
      let freshPropertyId: number | null = null;
      let freshWarning = "";
      if (seller) {
        await c.env.DB.prepare(
          "INSERT INTO crm_customer_roles(lead_id,seller,buyer,buying_ready,updated_at) VALUES(?,1,0,0,?) ON CONFLICT(lead_id) DO UPDATE SET seller=1,updated_at=excluded.updated_at",
        )
          .bind(lead.id, now)
          .run();
        if (seller.freshMeat) {
          try {
            freshPropertyId = await freshForSeller(c.env, viewer, lead, seller);
          } catch (error) {
            freshWarning =
              error instanceof Error ? error.message : "A Fresh Meat ingatlan nem jött létre.";
          }
        }
      }
      if (ownerId !== viewer.id) {
        await tell({
          userId: ownerId,
          kind: "assignment",
          title: "Új ügyfelet kaptál",
          body: `${viewer.name} hozzád rendelte: ${name}.`,
          leadId: lead.id,
          actorId: viewer.id,
          actorName: viewer.name,
        });
      }
      return Response.json(
        {
          ...(await loadSnapshot(db, viewer)),
          created: { leadId: lead.id, freshPropertyId, freshWarning },
        },
        { status: 201 },
      );
    }

    const leadId = Number(body.leadId ?? body.id);
    if (!Number.isInteger(leadId) || leadId <= 0)
      return bad(400, "Az ügyfél azonosítója hiányzik.");
    const lead = await getLead(db, leadId);
    if (!lead) return bad(404, "Az ügyfél nem található.");
    if (!canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId))
      return bad(403, "Ehhez az ügyfélhez nincs hozzáférésed.");
    const notifyOwner = (
      input: Omit<Parameters<typeof notify>[2], "userId" | "leadId" | "actorId" | "actorName">,
    ) =>
      viewer.id !== lead.ownerId
        ? tell({
            ...input,
            userId: lead.ownerId,
            leadId,
            actorId: viewer.id,
            actorName: viewer.name,
          })
        : undefined;

    if (SEARCH_ACTIONS.has(action) && buyerDealOf(lead.buyerDeal) === "rent")
      return bad(
        409,
        "Bérlést kereső ügyfélnél az automatikus keresés nem fut, mert a források eladó ingatlanokat adnak. A bérleményt kézzel párosítsd.",
      );

    if (action === "search_city_life") {
      const catalog = await search.cityLifeCatalog();
      if (catalog.status !== "completed")
        return Response.json(catalog, {
          status: catalog.status === "running" ? 202 : 502,
          headers: noStore,
        });
      try {
        const result = await search.cityLifeResults(
          criteriaOf(lead),
          catalog.search,
          catalog.warning,
        );
        return Response.json(
          { status: "completed", cached: catalog.cached, search: result },
          { headers: noStore },
        );
      } catch (error) {
        if (error && typeof error === "object" && "detailsPending" in error) {
          return Response.json(
            {
              status: "running",
              progress: {
                pagesChecked: catalog.search.pagesChecked,
                totalPages: catalog.search.pagesChecked,
                message: "A kötelező feltételek ellenőrzése és a részletes hirdetések mentése…",
              },
            },
            { status: 202, headers: noStore },
          );
        }
        throw error;
      }
    }

    if (action === "search_city_life_owners") {
      const urls = Array.isArray(body.urls)
        ? [
            ...new Set(
              body.urls
                .map(String)
                .map((u) => u.trim())
                .filter((u) => /^https:\/\/(?:www\.)?ingatlan\.com\/\d+\/?$/i.test(u)),
            ),
          ].slice(0, 10)
        : [];
      const pairs = await Promise.all(
        urls.map(async (u) => [listingKey(u), await search.ownerOf(u)] as const),
      );
      return Response.json(
        { owners: Object.fromEntries(pairs.filter(([key, owner]) => !!(key && owner))) },
        { headers: noStore },
      );
    }

    if (action === "search_external_source") {
      const source = pick(body, "searchSource");
      if (source !== "private")
        return bad(400, "Csak az ingatlan.com magánhirdetési forrás használható.");
      if (!lead.searchPrivate)
        return bad(400, "Ez a keresési forrás nincs bekapcsolva az ügyféligényben.");
      const result = await search.searchPrivate(source, criteriaOf(lead));
      return Response.json(result, {
        status: result.status === "running" ? 202 : result.status === "failed" ? 502 : 200,
        headers: noStore,
      });
    }

    if (action === "refresh_match_owners") {
      const matches = (
        await db
          .select()
          .from(tables.crmPropertyMatches)
          .where(eq(tables.crmPropertyMatches.leadId, leadId))
      )
        .filter((m) => m.sourceCategory === "city_life" && !m.listingOwnerName.trim() && !!m.url)
        .slice(0, 10);
      const owners = await Promise.all(
        matches.map(async (m) => ({ id: m.id, owner: await search.ownerOf(m.url) })),
      );
      for (const item of owners) {
        if (item.owner)
          await db
            .update(tables.crmPropertyMatches)
            .set({ listingOwnerName: item.owner })
            .where(eq(tables.crmPropertyMatches.id, item.id));
      }
      return snapshot();
    }

    if (action === "set_address_mode") {
      if (!isAddressMode(body.addressMode)) return bad(400, "Érvénytelen megszólítás.");
      if (body.addressMode === lead.addressMode) return snapshot();
      await db
        .update(tables.crmLeads)
        .set({ addressMode: body.addressMode, updatedAt: now })
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        {
          leadId,
          kind: "edit",
          body: `Megszólítás: ${addressModeLabel(lead.addressMode)} → ${addressModeLabel(body.addressMode)}.`,
        },
        viewer,
        now,
      );
      return snapshot();
    }

    if (action === "update_lead") {
      if (
        "roomCount" in body &&
        body.roomCount !== lead.roomCount &&
        !isValidMinimumRooms(body.roomCount)
      )
        return bad(400, "A minimum szobaszám egész szám legyen.");
      const cityLife =
        "searchCityLife" in body ? pickBool(body, "searchCityLife") : lead.searchCityLife;
      const priv = "searchPrivate" in body ? pickBool(body, "searchPrivate") : lead.searchPrivate;
      const deal = "buyerDeal" in body ? buyerDealOf(body.buyerDeal) : buyerDealOf(lead.buyerDeal);
      // A puszta státuszváltás eladónál is működik, akinek nincs keresési forrása; bérlőnél forrás sem kell.
      if (deal === "buy" && !cityLife && !priv && !isStatusOnlyUpdate(body))
        return bad(400, "Válassz legalább egy keresési forrást.");
      const patch: Record<string, unknown> = { updatedAt: now };
      if (lead.sharedCustomerId && ["name", "phone", "email", "address"].some((key) => key in body))
        await updateSharedContacts(c.env.DB, viewer, lead.sharedCustomerId, body);
      for (const field of LEAD_TEXT_FIELDS) {
        if (field in body && !(lead.sharedCustomerId && ["name", "phone", "email"].includes(field)))
          patch[field] = pick(body, field);
      }
      if ("propertyType" in body)
        patch.propertyType = normalizePropertyType(pick(body, "propertyType"));
      if ("propertySubtype" in body || "propertyType" in body) {
        const type = "propertyType" in body ? pick(body, "propertyType") : lead.propertyType;
        patch.propertySubtype = subtypeFor(
          normalizePropertyType(type),
          "propertySubtype" in body ? pick(body, "propertySubtype") : lead.propertySubtype || type,
        );
      }
      if ("livingRoomRequired" in body)
        patch.livingRoomRequired = pickBool(body, "livingRoomRequired");
      if ("elevatorRequired" in body) patch.elevatorRequired = pickBool(body, "elevatorRequired");
      if ("balconyRequired" in body) patch.balconyRequired = pickBool(body, "balconyRequired");
      if ("searchCityLife" in body) patch.searchCityLife = pickBool(body, "searchCityLife");
      if ("searchPrivate" in body) patch.searchPrivate = pickBool(body, "searchPrivate");
      if ("buyerDeal" in body) patch.buyerDeal = deal;
      patch.searchCompetitor = false;
      const status =
        body.status !== undefined && LEAD_STATUSES.has(pick(body, "status"))
          ? pick(body, "status")
          : undefined;
      if (status) patch.status = status;
      await db.update(tables.crmLeads).set(patch).where(eq(tables.crmLeads.id, leadId));
      if (
        status &&
        status !== lead.status &&
        status !== "closed" &&
        body.nextFollowUpAt === undefined
      )
        await scheduleAutomaticFollowUp(db, leadId, now);
      const note = pick(body, "note");
      if (note) await appendNote(db, { leadId, kind: "edit", body: note }, viewer, now);
      await notifyOwner({
        kind: "note",
        title: `Módosítás: ${lead.name}`,
        body: `${viewer.name} módosította az ügyfél adatait.`,
      });
      return snapshot();
    }

    if (action === "update_seller_details") {
      const role = await sellerRole(c.env.DB, leadId);
      if (!role?.seller) return bad(409, "Az ügyfél nem eladóként rögzített ügyfél.");
      const details = sanitizeSellerDetails(body.seller);
      if (!details.propertyType || !details.city)
        return bad(400, "Az eladó ingatlan típusa és települése kötelező.");
      await db
        .update(tables.crmLeads)
        .set({ sellerDetails: JSON.stringify(details), updatedAt: now })
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        { leadId, kind: "edit", body: `${viewer.name} módosította az eladó ingatlan adatait.` },
        viewer,
        now,
      );
      // Utólagos "igen, van Fresh Meat-je": a piszkozat ugyanazzal a mentési kulccsal jön létre (ismételhető).
      let freshWarning = "";
      let freshPropertyId: number | null = null;
      if (details.freshMeat && !parseSellerDetails(lead.sellerDetails)?.freshMeat) {
        try {
          freshPropertyId = await freshForSeller(c.env, viewer, lead, details);
        } catch (error) {
          freshWarning =
            error instanceof Error ? error.message : "A Fresh Meat ingatlan nem jött létre.";
        }
      }
      return Response.json({
        ...(await loadSnapshot(db, viewer)),
        created: { leadId, freshPropertyId, freshWarning },
      });
    }

    if (action === "add_buyer_role") {
      const role = await sellerRole(c.env.DB, leadId);
      if (!role?.seller) return bad(409, "Az ügyfél nem eladóként rögzített ügyfél.");
      if (!role.buyer) {
        await c.env.DB.prepare(
          "UPDATE crm_customer_roles SET buyer=1,buying_ready=0,updated_at=? WHERE lead_id=?",
        )
          .bind(now, leadId)
          .run();
        await db
          .update(tables.crmLeads)
          .set({ searchCityLife: true, updatedAt: now })
          .where(eq(tables.crmLeads.id, leadId));
        await appendNote(
          db,
          { leadId, kind: "edit", body: `${viewer.name} vevői szerepkört adott az eladóhoz.` },
          viewer,
          now,
        );
      }
      return snapshot();
    }

    // Szerepkör-váltás a kartonról: vevő, eladó vagy mindkettő. Adatot nem töröl: a keresési igény és az eladó
    // ingatlan adatai megmaradnak, így a visszaváltás után is ott vannak.
    if (action === "set_customer_role") {
      const next = pick(body, "role");
      if (next !== "buyer" && next !== "seller" && next !== "both")
        return bad(400, "Ismeretlen szerepkör.");
      const role = await sellerRole(c.env.DB, leadId);
      const was = role?.seller ? (role.buyer ? "both" : "seller") : "buyer";
      if (next === was) return snapshot();
      const wantsSeller = next !== "buyer";
      const wantsBuyer = next !== "seller";
      const stored = parseSellerDetails(lead.sellerDetails);
      const details = body.seller === undefined ? stored : sanitizeSellerDetails(body.seller);
      // Az eladó ingatlan adatai a váltáskor nem kötelezők: később a kartonon is megadhatók.
      // Ha viszont jönnek adatok, a típus és a település kell (a Fresh Meat piszkozathoz is).
      if (wantsSeller && body.seller !== undefined && (!details?.propertyType || !details.city))
        return bad(400, "Az eladó ingatlan típusa és települése kötelező.");
      const addsBuyer = wantsBuyer && !(role ? role.buyer : true);
      await db
        .update(tables.crmLeads)
        .set({
          ...(wantsSeller && details ? { sellerDetails: JSON.stringify(details) } : {}),
          // Új vevőnél legalább a City Life kínálatban keresünk (mint a "Vevő is" gombnál).
          ...(addsBuyer && !lead.searchCityLife && !lead.searchPrivate
            ? { searchCityLife: true }
            : {}),
          updatedAt: now,
        })
        .where(eq(tables.crmLeads.id, leadId));
      const row = await c.env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
        .bind(leadId)
        .first<Record<string, unknown>>();
      const ready = wantsBuyer && row && profileReady(row) ? 1 : 0;
      await c.env.DB.prepare(
        "INSERT INTO crm_customer_roles(lead_id,seller,buyer,buying_ready,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET seller=excluded.seller,buyer=excluded.buyer,buying_ready=excluded.buying_ready,updated_at=excluded.updated_at",
      )
        .bind(leadId, wantsSeller ? 1 : 0, wantsBuyer ? 1 : 0, ready, now)
        .run();
      const label = { buyer: "vevő", seller: "eladó", both: "eladó + vevő" } as const;
      await appendNote(
        db,
        {
          leadId,
          kind: "edit",
          body: `${viewer.name} módosította a szerepkört: ${label[was]} → ${label[next]}.`,
        },
        viewer,
        now,
      );
      // Eladóvá váláskor (vagy utólagos "igen" válasznál) a Fresh Meat piszkozat is létrejön.
      let freshWarning = "";
      let freshPropertyId: number | null = null;
      if (wantsSeller && details?.freshMeat && !(role?.seller && stored?.freshMeat)) {
        try {
          freshPropertyId = await freshForSeller(c.env, viewer, lead, details);
        } catch (error) {
          freshWarning =
            error instanceof Error ? error.message : "A Fresh Meat ingatlan nem jött létre.";
        }
      }
      return Response.json({
        ...(await loadSnapshot(db, viewer)),
        created: { leadId, freshPropertyId, freshWarning },
      });
    }

    if (action === "update_customer_profile") {
      const addressMode = body.addressMode === undefined ? lead.addressMode : body.addressMode;
      if (!isAddressMode(addressMode)) return bad(400, "Érvénytelen megszólítás.");
      const name = pick(body, "name");
      const phone = dedupePhone(pick(body, "phone"));
      const email = trimLower(pick(body, "email"));
      const address = pick(body, "address");
      if (!name || name.length > 160)
        return bad(400, "A név megadása kötelező, és legfeljebb 160 karakter lehet.");
      if (phone && !/^\+?[0-9]{7,15}$/.test(phone))
        return bad(400, "Adj meg érvényes telefonszámot (például: +36301234567).");
      if (email && !isValidEmail(email)) return bad(400, "Az e-mail-cím formátuma hibás.");
      if (address.length > 500) return bad(400, "A lakcím legfeljebb 500 karakter lehet.");
      const duplicates = await findDuplicateCustomer(
        db,
        { phone, email, sharedCustomerId: lead.sharedCustomerId },
        leadId,
      );
      if (duplicates.strong && viewer.id !== (c.env.CRM_BOSS_ID || BOSS_ID)) {
        return bad(409, "Ez a telefonszám vagy e-mail-cím már egy másik ügyfélnél szerepel.", {
          code: "duplicate",
          duplicate: duplicateFor(viewer, duplicates.strong),
        });
      }
      if (lead.sharedCustomerId)
        await updateSharedContacts(c.env.DB, viewer, lead.sharedCustomerId, {
          name,
          phone,
          email,
          address,
        });
      await db
        .update(tables.crmLeads)
        .set(
          lead.sharedCustomerId
            ? { addressMode, updatedAt: now }
            : { name, phone, email, address, addressMode, updatedAt: now },
        )
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        {
          leadId,
          kind: "edit",
          body:
            `${viewer.name} módosította az ügyfél alapadatait.` +
            (addressMode !== lead.addressMode
              ? ` Megszólítás: ${addressModeLabel(lead.addressMode)} → ${addressModeLabel(addressMode)}.`
              : ""),
        },
        viewer,
        now,
      );
      await notifyOwner({
        kind: "note",
        title: `Módosítás: ${name}`,
        body: `${viewer.name} módosította az ügyfél alapadatait.`,
      });
      return snapshot();
    }

    if (action === "edit_note") {
      const noteId = Number(body.noteId);
      if (!Number.isSafeInteger(noteId) || noteId <= 0)
        return bad(400, "Érvénytelen bejegyzésazonosító.");
      if (
        typeof body.body !== "string" ||
        !body.body.trim() ||
        body.body.trim().length > MAX_HISTORY_NOTE_LENGTH
      )
        return bad(400, `A bejegyzés 1–${MAX_HISTORY_NOTE_LENGTH} karakter legyen.`);
      if (typeof body.expectedBody !== "string" || typeof body.expectedEditedAt !== "string")
        return bad(400, "Hiányzik a bejegyzés eredeti változata. Nyisd meg újra a szerkesztést.");
      const n = tables.crmLeadNotes;
      const [note] = await db
        .select()
        .from(n)
        .where(and(eq(n.id, noteId), eq(n.leadId, leadId)))
        .limit(1);
      if (!note) return bad(404, "A bejegyzés nem található ennél az ügyfélnél.");
      if (
        !canEditHistoryNote(note, viewer.id) &&
        !(lead.sharedCustomerId && isBoss(viewer) && note.origin === "manual")
      )
        return bad(403, "Csak a saját, kézzel írt bejegyzéseidet szerkesztheted.");
      // Atomic compare-and-update prevents silent overwrites by another device.
      const updated = await db
        .update(n)
        .set({ body: body.body.trim(), editedAt: now })
        .where(
          and(
            eq(n.id, noteId),
            eq(n.leadId, leadId),
            lead.sharedCustomerId && isBoss(viewer) ? undefined : eq(n.actorId, viewer.id),
            eq(n.origin, "manual"),
            eq(n.body, body.expectedBody),
            eq(n.editedAt, body.expectedEditedAt),
          ),
        )
        .returning({ id: n.id });
      if (!updated.length)
        return bad(
          409,
          "A bejegyzés időközben megváltozott. Másold ki a javításodat, majd frissítsd az oldalt és nyisd meg újra a szerkesztést.",
        );
      return snapshot();
    }

    if (action === "add_note") {
      const kind = pick(body, "kind", "note");
      const followUpAt =
        body.nextFollowUpAt === undefined ? undefined : pick(body, "nextFollowUpAt");
      const followUpNote =
        body.nextFollowUpNote === undefined ? undefined : pick(body, "nextFollowUpNote");
      let text = pick(body, "body");
      const origin = text ? "manual" : "system";
      if (!text && (followUpAt || followUpNote)) {
        const suffix = followUpNote ? ` – ${followUpNote}` : "";
        text =
          kind === "re_pairing"
            ? `Újrapárosítás beállítva: ${followUpAt || "dátum nélkül"}${suffix}`
            : kind === "follow_up"
              ? `Új utánkövetés beállítva: ${followUpAt || "dátum nélkül"}${suffix}`
              : `Következő lépés beállítva${followUpAt ? `: ${followUpAt}` : ""}${suffix}`;
      }
      if (!text)
        return bad(400, "Adj meg megjegyzést, utánkövetési dátumot vagy következő lépést.");
      const matchId = body.matchId ? Number(body.matchId) : null;
      await appendNote(
        db,
        { leadId, matchId: Number.isInteger(matchId) ? matchId : null, kind, body: text, origin },
        viewer,
        now,
      );
      const requestedStatus =
        body.status !== undefined && LEAD_STATUSES.has(pick(body, "status"))
          ? pick(body, "status")
          : undefined;
      const effective = requestedStatus ?? lead.status;
      const patch: Record<string, unknown> = { updatedAt: now };
      if (followUpAt === undefined) {
        if (effective !== "closed") patch.nextFollowUpAt = defaultFollowUpDate(now);
      } else patch.nextFollowUpAt = followUpAt;
      if (followUpNote !== undefined) patch.nextFollowUpNote = followUpNote;
      if (requestedStatus) patch.status = requestedStatus;
      if ((kind === "follow_up" || kind === "re_pairing") && followUpAt)
        patch.status = lead.status === "closed" ? "closed" : "follow_up";
      await db.update(tables.crmLeads).set(patch).where(eq(tables.crmLeads.id, leadId));
      await notifyOwner({
        kind: "note",
        title: `Új bejegyzés: ${lead.name}`,
        body: `${viewer.name}: ${text.slice(0, 180)}`,
      });
      return snapshot();
    }

    if (action === "set_followup") {
      const at = pick(body, "nextFollowUpAt");
      const note = pick(body, "nextFollowUpNote");
      await db
        .update(tables.crmLeads)
        .set({
          nextFollowUpAt: at,
          nextFollowUpNote: note,
          status: lead.status === "closed" ? "closed" : "follow_up",
          updatedAt: now,
        })
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        {
          leadId,
          kind: "follow_up",
          body: at
            ? `Új utánkövetés beállítva: ${at}${note ? ` – ${note}` : ""}`
            : "Az utánkövetés törölve.",
        },
        viewer,
        now,
      );
      await notifyOwner({
        kind: "follow_up",
        title: `Utánkövetés módosult: ${lead.name}`,
        body: at
          ? `${viewer.name} ${at} napra állított feladatot${note ? `: ${note}` : "."}`
          : `${viewer.name} törölte az utánkövetést.`,
      });
      return snapshot();
    }

    if (action === "create_match") {
      const source = pick(body, "sourceCategory");
      if (!MATCH_SOURCES.has(source)) return bad(400, "Válassz forrást az ingatlanhoz.");
      const phantom =
        source === "phantom" ? await phantomMatchSource(db, pick(body, "reference")) : null;
      if (source === "phantom" && !phantom)
        return bad(400, "A fantom ingatlan nem található vagy már nem aktív.");
      const data = phantom ?? {
        title: pick(body, "title"),
        reference: pick(body, "reference"),
        url: pick(body, "url"),
        price: pick(body, "price"),
        area: pick(body, "area"),
        location: pick(body, "location"),
        propertyType: pick(body, "propertyType"),
        roomCount: pick(body, "roomCount"),
        floor: pick(body, "floor"),
        condition: pick(body, "condition"),
        basics: pick(body, "basics"),
        notes: pick(body, "notes"),
        listingOwnerName:
          pick(body, "listingOwnerName") ||
          (source === "city_life" ? await search.ownerOf(pick(body, "url")) : ""),
      };
      if (!data.title) return bad(400, "Az ingatlan megnevezése kötelező.");
      const key = listingKey(data.url);
      const existing = await db
        .select({
          url: tables.crmPropertyMatches.url,
          sourceCategory: tables.crmPropertyMatches.sourceCategory,
          reference: tables.crmPropertyMatches.reference,
        })
        .from(tables.crmPropertyMatches)
        .where(eq(tables.crmPropertyMatches.leadId, leadId));
      if (
        (source === "phantom" &&
          existing.some((m) => m.sourceCategory === "phantom" && m.reference === data.reference)) ||
        (key && existing.some((m) => listingKey(m.url) === key))
      ) {
        return snapshot();
      }
      const [match] = await db
        .insert(tables.crmPropertyMatches)
        .values({
          leadId,
          sourceCategory: source,
          ...data,
          status: "found",
          createdById: viewer.id,
          createdByName: viewer.name,
          updatedAt: now,
        })
        .returning();
      if (!match) return bad(500, "A párosítás mentése nem sikerült.");
      await appendNote(
        db,
        {
          leadId,
          matchId: match.id,
          kind: "match",
          body: `${viewer.name} új ingatlant párosított az ügyfélhez: ${data.title}.`,
        },
        viewer,
        now,
      );
      if (lead.status !== "closed") await scheduleAutomaticFollowUp(db, leadId, now);
      await notifyOwner({
        kind: "match",
        title: `Új párosítás: ${lead.name}`,
        body: `${viewer.name} párosította: ${data.title}.`,
      });
      return snapshot(201);
    }

    if (action === "create_matches") {
      const items = Array.isArray(body.matches)
        ? body.matches.filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
        : [];
      if (!items.length) return bad(400, "Legalább egy ingatlant jelölj ki.");
      if (items.length > 50) return bad(400, "Egyszerre legfeljebb ötven ingatlan párosítható.");
      const rows = items.map((m) => ({
        title: pick(m, "title"),
        reference: pick(m, "reference"),
        sourceCategory: pick(m, "sourceCategory"),
        url: pick(m, "url"),
        price: pick(m, "price"),
        area: pick(m, "area"),
        location: pick(m, "location"),
        propertyType: pick(m, "propertyType"),
        roomCount: pick(m, "roomCount"),
        floor: pick(m, "floor"),
        condition: pick(m, "condition"),
        basics: pick(m, "basics"),
        notes: pick(m, "notes"),
        listingOwnerName: pick(m, "listingOwnerName"),
      }));
      if (rows.some((r) => !MATCH_SOURCES.has(r.sourceCategory)))
        return bad(400, "Érvénytelen ingatlanforrás érkezett.");
      const resolved: typeof rows = [];
      for (const row of rows) {
        if (row.sourceCategory !== "phantom") {
          resolved.push(row);
          continue;
        }
        const phantom = await phantomMatchSource(db, row.reference);
        if (!phantom)
          return bad(
            400,
            `A(z) ${row.reference || "ismeretlen"} fantom ingatlan nem található vagy már nem aktív.`,
          );
        resolved.push({ ...row, ...phantom, sourceCategory: "phantom" });
      }
      if (resolved.some((r) => !r.title))
        return bad(400, "Minden kijelölt ingatlannak szüksége van megnevezésre.");
      const owners = new Map<string, string>();
      for (const row of resolved) {
        if (row.listingOwnerName || row.sourceCategory !== "city_life") continue;
        const key = listingKey(row.url);
        if (key && !owners.has(key)) owners.set(key, await search.ownerOf(row.url));
      }
      const existing = await db
        .select({
          url: tables.crmPropertyMatches.url,
          sourceCategory: tables.crmPropertyMatches.sourceCategory,
          reference: tables.crmPropertyMatches.reference,
        })
        .from(tables.crmPropertyMatches)
        .where(eq(tables.crmPropertyMatches.leadId, leadId));
      const seenUrls = new Set(existing.map((m) => listingKey(m.url)).filter(Boolean));
      const seenPhantoms = new Set(
        existing
          .filter((m) => m.sourceCategory === "phantom")
          .map((m) => m.reference)
          .filter(Boolean),
      );
      let added = 0;
      for (const row of resolved) {
        if (row.sourceCategory === "phantom" && seenPhantoms.has(row.reference)) continue;
        const key = listingKey(row.url);
        if (key && seenUrls.has(key)) continue;
        const [match] = await db
          .insert(tables.crmPropertyMatches)
          .values({
            leadId,
            sourceCategory: row.sourceCategory,
            title: row.title,
            reference: row.reference,
            url: row.url,
            price: row.price,
            area: row.area,
            location: row.location,
            propertyType: row.propertyType,
            roomCount: row.roomCount,
            floor: row.floor,
            condition: row.condition,
            basics: row.basics,
            notes: row.notes,
            listingOwnerName:
              row.listingOwnerName ||
              (row.sourceCategory === "city_life" ? (owners.get(listingKey(row.url)) ?? "") : ""),
            status: "found",
            createdById: viewer.id,
            createdByName: viewer.name,
            updatedAt: now,
          })
          .returning();
        if (!match) continue;
        await appendNote(
          db,
          {
            leadId,
            matchId: match.id,
            kind: "match",
            body: `${viewer.name} új ingatlant párosított az ügyfélhez: ${row.title}.`,
          },
          viewer,
          now,
        );
        added += 1;
        if (key) seenUrls.add(key);
        if (row.sourceCategory === "phantom") seenPhantoms.add(row.reference);
      }
      if (added > 0 && lead.status !== "closed") await scheduleAutomaticFollowUp(db, leadId, now);
      await notifyOwner({
        kind: "match",
        title: `Új párosítások: ${lead.name}`,
        body: `${viewer.name} ${resolved.length} ingatlant párosított az ügyfélhez.`,
      });
      return snapshot(201);
    }

    if (action === "update_match") {
      const matchId = Number(body.matchId);
      const [match] = await db
        .select()
        .from(tables.crmPropertyMatches)
        .where(eq(tables.crmPropertyMatches.id, matchId))
        .limit(1);
      if (!match || match.leadId !== leadId)
        return bad(404, "A párosított ingatlan nem található.");
      const patch: Record<string, unknown> = { updatedAt: now };
      const status =
        body.status !== undefined && MATCH_STATUSES.has(pick(body, "status"))
          ? pick(body, "status")
          : undefined;
      if (status) patch.status = status;
      if (body.outcome !== undefined) patch.outcome = pick(body, "outcome");
      if (body.nextFollowUpAt !== undefined) patch.nextFollowUpAt = pick(body, "nextFollowUpAt");
      if (body.title !== undefined) {
        const title = pick(body, "title");
        if (!title) return bad(400, "Az ingatlan megnevezése kötelező.");
        patch.title = title;
      }
      for (const field of MATCH_FIELDS)
        if (body[field] !== undefined) patch[field] = pick(body, field);
      await db
        .update(tables.crmPropertyMatches)
        .set(patch)
        .where(eq(tables.crmPropertyMatches.id, matchId));
      if (status && status !== match.status && lead.status !== "closed")
        await scheduleAutomaticFollowUp(db, leadId, now);
      const text = pick(body, "note") || pick(body, "outcome");
      if (text)
        await appendNote(
          db,
          { leadId, matchId, kind: "match", body: `${match.title}: ${text}` },
          viewer,
          now,
        );
      return snapshot();
    }

    if (action === "assign_lead") {
      return bad(409, "Az ügyfélátadás helyett kérd a BOSS-t az elkülönített megosztásra.");
    }

    if (action === "close_lead") {
      const reason = pick(body, "reason");
      if (!reason || !Object.hasOwn(closeReasons, reason))
        return bad(400, "Válassz lezárási okot.");
      await db
        .update(tables.crmLeads)
        .set({
          status: "closed",
          closedReason: reason,
          closedAt: now,
          nextFollowUpAt: "",
          nextFollowUpNote: "",
          updatedAt: now,
        })
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        { leadId, kind: "closed", body: `Az ügy lezárva: ${closeReasons[reason]}.` },
        viewer,
        now,
      );
      const note = pick(body, "note");
      if (note)
        await appendNote(db, { leadId, kind: "note", body: note, origin: "manual" }, viewer, now);
      return snapshot();
    }

    if (action === "reopen_lead") {
      await db
        .update(tables.crmLeads)
        .set({
          status: "follow_up",
          closedReason: "",
          closedAt: "",
          nextFollowUpAt: defaultFollowUpDate(now),
          updatedAt: now,
        })
        .where(eq(tables.crmLeads.id, leadId));
      await appendNote(
        db,
        { leadId, kind: "reopened", body: "Az ügy újra megnyitva, utánkövetés folytatódik." },
        viewer,
        now,
      );
      return snapshot();
    }

    return bad(400, "Ismeretlen CRM-művelet.");
  } catch (error) {
    if (error instanceof SharedCustomerError) return bad(error.status, error.message);
    return bad(500, friendlyError(error));
  }
});
