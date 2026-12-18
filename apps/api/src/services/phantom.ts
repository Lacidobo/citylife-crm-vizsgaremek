import { type Db, tables } from "@crm/db";
import {
  assertPhantomActivatable,
  canEditPhantom,
  clip,
  describePhantomMatch,
  filterPhantomMatches,
  IMAGE_TYPES,
  initials,
  isPhantomActive,
  type LeadForPhantom,
  MAX_IMAGE_BYTES,
  phantomImageUrl,
  phantomToDto,
  sanitizePhantomInput,
} from "@crm/domain";
import { desc, eq } from "drizzle-orm";
import type { Viewer } from "../types";
import { canSeeLead } from "./leads";

export type PhantomProperty = typeof tables.crmPhantomProperties.$inferSelect;

/** Fantom ingatlan a belső kód alapján (nagybetűsítve); nincs találat: null. */
export async function findPhantomByCode(db: Db, code: string): Promise<PhantomProperty | null> {
  const normalized = clip(code, 40).toUpperCase();
  if (!normalized) return null;
  const [row] = await db
    .select()
    .from(tables.crmPhantomProperties)
    .where(eq(tables.crmPhantomProperties.internalCode, normalized))
    .limit(1);
  return row ?? null;
}

/** Az aktív fantom ingatlan párosítható formában; inaktívnál vagy ismeretlennél null. */
export async function phantomMatchSource(db: Db, reference: string) {
  const p = await findPhantomByCode(db, reference);
  if (!p || !isPhantomActive(p.status)) return null;
  const area = p.area ? `${p.area}${/m(?:²|2)/i.test(p.area) ? "" : " m²"}` : "";
  return {
    title: [p.internalCode, p.propertyType, p.city, p.district].filter(Boolean).join(" · "),
    reference: p.internalCode,
    url: "",
    price: p.price,
    area,
    location: [p.city, p.district, p.addressPartial].filter(Boolean).join(", "),
    propertyType: p.propertyType,
    roomCount: p.roomCount,
    floor: p.floor,
    condition: p.condition,
    basics: [
      p.addressPartial,
      area,
      p.roomCount ? `${p.roomCount} szoba` : "",
      p.lotArea ? `Telek: ${p.lotArea}` : "",
      p.floor ? `Emelet: ${p.floor}` : "",
      p.lift ? `Lift: ${p.lift}` : "",
      p.balconyTerrace ? `Erkély/terasz: ${p.balconyTerrace}` : "",
      p.garageParking ? `Parkolás: ${p.garageParking}` : "",
      p.heating ? `Fűtés: ${p.heating}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    notes: [
      "FANTOM – BELSŐ KÍNÁLAT. Nyilvánosan nem hirdethető.",
      p.shortDescription,
      p.otherParameters,
    ]
      .filter(Boolean)
      .join(" "),
    listingOwnerName: p.managedByName,
  };
}

type Actor = Pick<Viewer, "id" | "name" | "role">;
export type PhantomResult<T = unknown> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string };
const forbidden = "Ezt a fantom ingatlant csak a kezelője vagy egy admin szerkesztheti.";

async function recordEvent(
  db: Db,
  property: Pick<PhantomProperty, "id" | "internalCode">,
  actor: Actor,
  kind: string,
  previous = "",
  next = "",
  details = "",
) {
  await db.insert(tables.crmPhantomPropertyEvents).values({
    phantomPropertyId: property.id,
    internalCode: property.internalCode,
    kind,
    previousStatus: previous,
    newStatus: next,
    actorId: actor.id,
    actorName: actor.name,
    details,
  });
}

export async function listPhantoms(db: Db, actor: Actor) {
  const rows = await db
    .select()
    .from(tables.crmPhantomProperties)
    .orderBy(desc(tables.crmPhantomProperties.updatedAt), desc(tables.crmPhantomProperties.id))
    .limit(1000);
  return rows.map((row) => phantomToDto(row, actor));
}

export async function getPhantom(db: Db, id: number): Promise<PhantomProperty | null> {
  if (!Number.isInteger(id) || id < 1) return null;
  const [row] = await db
    .select()
    .from(tables.crmPhantomProperties)
    .where(eq(tables.crmPhantomProperties.id, id))
    .limit(1);
  return row ?? null;
}

/** Kép feltöltése az R2-be; csak JPG/PNG/WebP, legfeljebb 8 MB. */
async function storeImage(bucket: R2Bucket | undefined, file: File, propertyId: number) {
  if (!IMAGE_TYPES.has(file.type)) throw new Error("Csak JPG, PNG vagy WebP kép tölthető fel.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("A kép mérete legfeljebb 8 MB lehet.");
  if (!bucket) throw new Error("A fantom ingatlan képtára jelenleg nem érhető el.");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const key = `phantom-properties/${propertyId}/${crypto.randomUUID()}.${ext}`;
  await bucket.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type, cacheControl: "private, no-store" },
    customMetadata: { propertyId: String(propertyId), originalName: clip(file.name, 180) },
  });
  return { key, fileName: clip(file.name, 180) || `${propertyId}.${ext}`, contentType: file.type };
}

export async function createPhantom(
  db: Db,
  bucket: R2Bucket | undefined,
  input: Record<string, unknown>,
  actor: Actor,
  image: File | null,
  mode: "draft" | "active" = "draft",
) {
  const data = sanitizePhantomInput(input, mode === "draft");
  if (mode === "active") assertPhantomActivatable(data);
  data.status = mode === "draft" ? "draft" : "active";
  const now = new Date().toISOString();
  const abbreviation = initials(actor.name);
  const [created] = await db
    .insert(tables.crmPhantomProperties)
    .values({
      ...data,
      internalCode: `pending-${crypto.randomUUID()}`,
      uploadedById: actor.id,
      uploadedByName: actor.name,
      uploadedByInitials: abbreviation,
      managedById: actor.id,
      managedByName: actor.name,
      managedByInitials: abbreviation,
      updatedById: actor.id,
      updatedByName: actor.name,
      lastCheckedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!created) throw new Error("A mentés nem sikerült.");
  const internalCode = `F-${String(created.id).padStart(4, "0")}`;
  const stored = image?.size ? await storeImage(bucket, image, created.id) : null;
  const imageFields = stored
    ? {
        imageObjectKey: stored.key,
        imageFileName: stored.fileName,
        imageContentType: stored.contentType,
      }
    : {};
  await db
    .update(tables.crmPhantomProperties)
    .set({ internalCode, ...imageFields, updatedAt: now })
    .where(eq(tables.crmPhantomProperties.id, created.id));
  const property = { ...created, internalCode, ...imageFields };
  await recordEvent(
    db,
    property,
    actor,
    mode === "draft" ? "draft_created" : "created",
    "",
    data.status,
    mode === "draft" ? "Fantom ingatlan piszkozat létrehozva." : "Fantom ingatlan létrehozva.",
  );
  return phantomToDto(property, actor);
}

export async function updatePhantom(
  db: Db,
  bucket: R2Bucket | undefined,
  id: number,
  input: Record<string, unknown>,
  actor: Actor,
  image: File | null,
  mode: "update" | "draft" | "activate" = "update",
): Promise<PhantomResult<{ property: ReturnType<typeof phantomToDto> }>> {
  const current = await getPhantom(db, id);
  if (!current) return { ok: false, status: 404, error: "A fantom ingatlan nem található." };
  if (!canEditPhantom(actor, current)) return { ok: false, status: 403, error: forbidden };
  if (mode === "draft" && current.status !== "draft")
    return { ok: false, status: 409, error: "Csak piszkozat menthető piszkozatként." };
  if (mode === "activate" && current.status !== "draft")
    return { ok: false, status: 409, error: "Csak piszkozat aktiválható." };
  if (mode === "update" && current.status === "draft")
    return { ok: false, status: 409, error: "A piszkozatot piszkozatként mentsd, vagy aktiváld." };
  const data = sanitizePhantomInput(input, mode === "draft");
  if (mode === "draft") data.status = "draft";
  if (mode === "activate") {
    assertPhantomActivatable(data);
    data.status = "active";
  }
  if (mode === "update" && data.status === "draft")
    return { ok: false, status: 400, error: "Aktív rekord nem állítható át piszkozatként." };
  const now = new Date().toISOString();
  const stored = image?.size ? await storeImage(bucket, image, current.id) : null;
  await db
    .update(tables.crmPhantomProperties)
    .set({
      ...data,
      ...(stored
        ? {
            imageObjectKey: stored.key,
            imageFileName: stored.fileName,
            imageContentType: stored.contentType,
          }
        : {}),
      updatedById: actor.id,
      updatedByName: actor.name,
      updatedAt: now,
    })
    .where(eq(tables.crmPhantomProperties.id, current.id));
  const kind =
    mode === "activate"
      ? "activated"
      : mode === "draft"
        ? "draft_saved"
        : current.status === data.status
          ? "updated"
          : "status_changed";
  const details =
    mode === "activate"
      ? "Fantom ingatlan piszkozat aktiválva."
      : mode === "draft"
        ? "Fantom ingatlan piszkozat frissítve."
        : current.status === data.status
          ? "Adatok frissítve."
          : "Státusz módosítva.";
  await recordEvent(db, current, actor, kind, current.status, data.status, details);
  const updated = await getPhantom(db, current.id);
  return { ok: true, property: phantomToDto(updated as PhantomProperty, actor) };
}

export async function replacePhantomImage(
  db: Db,
  bucket: R2Bucket | undefined,
  id: number,
  image: File | null,
  actor: Actor,
): Promise<PhantomResult<{ property: ReturnType<typeof phantomToDto> }>> {
  if (!Number.isInteger(id) || id < 1)
    return { ok: false, status: 400, error: "Érvénytelen fantom ingatlan azonosító." };
  const current = await getPhantom(db, id);
  if (!current) return { ok: false, status: 404, error: "A fantom ingatlan nem található." };
  if (!canEditPhantom(actor, current)) return { ok: false, status: 403, error: forbidden };
  if (!image?.size) return { ok: false, status: 400, error: "Válassz ki egy képet a cseréhez." };
  const stored = await storeImage(bucket, image, current.id);
  const now = new Date().toISOString();
  let updated: PhantomProperty | undefined;
  try {
    [updated] = await db
      .update(tables.crmPhantomProperties)
      .set({
        imageObjectKey: stored.key,
        imageFileName: stored.fileName,
        imageContentType: stored.contentType,
        updatedById: actor.id,
        updatedByName: actor.name,
        updatedAt: now,
      })
      .where(eq(tables.crmPhantomProperties.id, current.id))
      .returning();
    if (!updated) throw new Error("A kép mentése nem sikerült.");
  } catch (error) {
    await bucket?.delete(stored.key).catch(() => undefined); // a fel nem használt új kép ne maradjon
    throw error;
  }
  try {
    await recordEvent(
      db,
      updated,
      actor,
      "image_replaced",
      current.status,
      current.status,
      "A fantom ingatlan képe lecserélve.",
    );
  } catch (error) {
    console.error("Phantom image replacement audit failed", error);
  }
  if (current.imageObjectKey)
    await bucket
      ?.delete(current.imageObjectKey)
      .catch((error) => console.error("Old phantom image cleanup failed", error));
  return { ok: true, property: phantomToDto(updated, actor) };
}

export async function checkPhantom(db: Db, id: number, actor: Actor): Promise<PhantomResult> {
  const current = await getPhantom(db, id);
  if (!current) return { ok: false, status: 404, error: "A fantom ingatlan nem található." };
  if (!canEditPhantom(actor, current))
    return {
      ok: false,
      status: 403,
      error: "Az aktualitást csak a kezelő vagy egy admin igazolhatja.",
    };
  const now = new Date().toISOString();
  await db
    .update(tables.crmPhantomProperties)
    .set({ lastCheckedAt: now, updatedById: actor.id, updatedByName: actor.name, updatedAt: now })
    .where(eq(tables.crmPhantomProperties.id, current.id));
  await recordEvent(
    db,
    current,
    actor,
    "checked",
    current.status,
    current.status,
    "Aktualitás ellenőrizve.",
  );
  return { ok: true };
}

/** Az ügyfélhez illő aktív fantom ingatlanok (belső kínálat), a felületnek szánt formában. */
export async function phantomMatchesForLead(
  db: Db,
  viewer: Viewer,
  leadId: number,
): Promise<PhantomResult<{ matches: unknown[] }>> {
  if (!Number.isInteger(leadId) || leadId < 1)
    return { ok: false, status: 400, error: "Érvénytelen ügyfélazonosító." };
  const [lead] = await db
    .select()
    .from(tables.crmLeads)
    .where(eq(tables.crmLeads.id, leadId))
    .limit(1);
  if (!lead || !canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId))
    return { ok: false, status: 404, error: "Az ügyfél nem érhető el." };
  const active = await db
    .select()
    .from(tables.crmPhantomProperties)
    .where(eq(tables.crmPhantomProperties.status, "active"))
    .orderBy(desc(tables.crmPhantomProperties.updatedAt))
    .limit(1000);
  const ids = new Set(filterPhantomMatches(active, lead as LeadForPhantom).map((row) => row.id));
  const matches = active
    .filter((row) => ids.has(row.id))
    .map((row) => ({
      id: row.id,
      internalCode: row.internalCode,
      title:
        [row.propertyType, row.city, row.district].filter(Boolean).join(" · ") || row.internalCode,
      city: row.city,
      district: row.district,
      addressPartial: row.addressPartial,
      propertyType: row.propertyType,
      transactionType: row.transactionType,
      price: row.price,
      area: row.area,
      roomCount: row.roomCount,
      shortDescription: row.shortDescription,
      lotArea: row.lotArea,
      floor: row.floor,
      condition: row.condition,
      imageUrl: phantomImageUrl(row),
      managerName: row.managedByName,
      managerInitials: row.managedByInitials,
      reason: describePhantomMatch(lead as LeadForPhantom, row),
    }));
  return { ok: true, matches };
}

export async function phantomImageResponse(
  db: Db,
  bucket: R2Bucket | undefined,
  id: number,
): Promise<Response> {
  const property = await getPhantom(db, id);
  if (!property?.imageObjectKey)
    return Response.json({ error: "A kép nem található." }, { status: 404 });
  const object = await bucket?.get(property.imageObjectKey);
  if (!object) return Response.json({ error: "A kép nem található." }, { status: 404 });
  return new Response(object.body, {
    headers: {
      "Content-Type": property.imageContentType || "image/jpeg",
      "Content-Disposition": `inline; filename="${property.imageFileName || `${property.internalCode}.jpg`}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** Egy ajánlati PDF adatai (City Life ajánlat): csak aktív fantom ingatlanhoz, hivatalos telefonszámmal. */
export async function phantomOffer(
  db: Db,
  code: string,
): Promise<PhantomResult<{ offer: Record<string, unknown> }>> {
  const property = await findPhantomByCode(db, code);
  if (!property) return { ok: false, status: 404, error: "Az ingatlanajánlat nem található." };
  if (property.status === "draft")
    return { ok: false, status: 409, error: "A Fantom ingatlant előbb aktiválni kell." };
  if (property.status !== "active")
    return {
      ok: false,
      status: 409,
      error: "City Life ajánlati PDF csak aktív ingatlanhoz készíthető.",
    };
  const [manager] = await db
    .select({
      name: tables.crmUsers.name,
      email: tables.crmUsers.email,
      officialPhone: tables.crmUsers.officialPhone,
    })
    .from(tables.crmUsers)
    .where(eq(tables.crmUsers.id, property.managedById))
    .limit(1);
  if (!manager?.officialPhone.trim()) {
    return {
      ok: false,
      status: 409,
      error:
        "A felelőshöz nincs hivatalos kapcsolattartói telefonszám beállítva. Add meg az Admin → Munkatársak oldalon (vagy a felelős a Beállításokban).",
    };
  }
  return {
    ok: true,
    offer: {
      offerCode: property.internalCode.trim(),
      city: property.city,
      district: property.district,
      addressPartial: property.addressPartial,
      propertyType: property.propertyType,
      transactionType: property.transactionType,
      price: formatOfferPrice(property.price),
      area: property.area,
      roomCount: property.roomCount,
      lotArea: property.lotArea,
      floor: property.floor,
      lift: property.lift,
      balconyTerrace: property.balconyTerrace,
      garageParking: property.garageParking,
      condition: property.condition,
      heating: property.heating,
      description: property.shortDescription.trim().slice(0, 700),
      imageUrl: phantomImageUrl(property),
      contact: {
        name: manager.name.trim(),
        // Az ügyfélnek szóló ajánlaton csak hivatalos @city-life.hu cím szerepelhet (mint a régi rendszerben).
        email: officialEmail((manager.email ?? "").trim()),
        phone: manager.officialPhone.trim(),
      },
    },
  };
}

/** Hivatalos (@city-life.hu) e-mail-cím; bármi más üresen marad, így magáncím nem kerül az ajánlatra. */
export const officialEmail = (value: string): string =>
  /@city-life\.hu$/i.test(value) ? value : "";

/** "45000000" → "45 000 000 Ft"; pénznem megadva marad; szöveg esetén Ft-ot fűz hozzá. */
export function formatOfferPrice(value: string): string {
  const t = value.trim();
  if (!t) return "";
  const m = t.match(/^(\d+|\d{1,3}(?:[ .\u00a0\u202f,]\d{3})+)(?:\s*(Ft|HUF|EUR|USD|€|\$))?$/i);
  if (m) {
    const n = Number((m[1] as string).replace(/\D/g, ""));
    if (Number.isSafeInteger(n)) {
      return `${new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, " ")} ${m[2] || "Ft"}`;
    }
  }
  return /(?:Ft|HUF|EUR|USD|€|\$)/i.test(t) ? t : `${t} Ft`;
}
