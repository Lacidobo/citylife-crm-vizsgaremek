// /api/fresh-meat: friss ingatlanok gyors összevetése az ügyféligényekkel. Funkciókapcsolóval védett
// (`fresh_meat`), minden hibaág magyar üzenettel és a régi státuszkódokkal.
import {
  BOSS_ID,
  FreshError,
  freshConfig,
  positive,
  requireFresh,
  validateProperty,
} from "@crm/domain";
import { Hono } from "hono";
import { addBuyer, customerCard, sellerCandidates } from "../services/fresh-customers";
import {
  accessProperty,
  events,
  freshOffer,
  leadView,
  listProperties,
  pair,
  pairings,
  photos,
  removePhoto,
  saveProperty,
  search,
  updateProperty,
  uploadPhoto,
} from "../services/fresh-meat";
import type { AppEnv } from "../types";

export const freshMeat = new Hono<AppEnv>();

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

/** JSON-törzs olvasása méretkorláttal (alapból 32 KB), tartalomtípus-ellenőrzéssel. */
export async function readJson(request: Request, limit = 32_768): Promise<Record<string, unknown>> {
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    throw new FreshError(415, "JSON-kérés szükséges.");
  if (Number(request.headers.get("Content-Length")) > limit)
    throw new FreshError(413, "Túl hosszú kérés.");
  const reader = request.body?.getReader();
  if (!reader) throw new FreshError(400, "Hiányzó kérés.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new FreshError(413, "Túl hosszú kérés.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new FreshError(400, "Hibás JSON-kérés.");
  }
}

function failure(error: unknown) {
  if (error instanceof FreshError) {
    return json(
      {
        ...(error.code ? { code: error.code } : {}),
        ...(error.fields ? { fields: error.fields } : {}),
        ...(error.candidates ? { candidates: error.candidates } : {}),
        error: error.message,
      },
      error.status,
    );
  }
  console.error("fresh_meat_failed", error instanceof Error ? error.name : "Error");
  return json(
    { error: "A Fresh Meat átmenetileg nem elérhető. Ellenőrizd a migrációt és a beállításokat." },
    503,
  );
}

freshMeat.use("*", async (c, next) => {
  try {
    requireFresh(c.get("viewer"), c.env, c.env.CRM_BOSS_ID || BOSS_ID);
  } catch (error) {
    return failure(error);
  }
  return next();
});

freshMeat.get("/photo/:id", async (c) => {
  try {
    const id = c.req.param("id");
    if (!/^[a-f0-9-]{36}$/.test(id) || !c.env.FRESH_MEAT_PHOTOS)
      throw new FreshError(404, "A fotó nem található.");
    const photo = await c.env.DB.prepare(
      "SELECT object_key,content_type,property_id FROM crm_fresh_photos WHERE id=?",
    )
      .bind(id)
      .first<{ object_key: string; content_type: string; property_id: number }>();
    if (!photo) throw new FreshError(404, "A fotó nem található.");
    await accessProperty(c.env, c.get("viewer"), photo.property_id);
    const object = await c.env.FRESH_MEAT_PHOTOS.get(photo.object_key);
    if (!object) throw new FreshError(404, "A fotó nem található.");
    return new Response(object.body, {
      headers: { "Content-Type": photo.content_type, ...headers },
    });
  } catch (error) {
    return failure(error);
  }
});

freshMeat.post("/photos", async (c) => {
  try {
    return json(await uploadPhoto(c.env, c.get("viewer"), c.req.raw, new URL(c.req.url)), 201);
  } catch (error) {
    return failure(error);
  }
});

freshMeat.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const params = new URL(c.req.url).searchParams;
    const id = (key: string) => positive(Number(params.get(key)));
    if (params.has("offer")) return json(await freshOffer(c.env, viewer, id("offer")));
    if (params.has("capabilities")) {
      return json({
        enabled: true,
        viewer: { id: viewer.id, name: viewer.name },
        users: [{ id: viewer.id, name: viewer.name }],
        photosEnabled: Boolean(c.env.FRESH_MEAT_PHOTOS),
        notificationMode: freshConfig(c.env, c.env.CRM_BOSS_ID || BOSS_ID).notifications,
      });
    }
    if (params.has("customer")) return json(await customerCard(c.env, viewer, id("customer")));
    if (params.has("property"))
      return json({ property: await accessProperty(c.env, viewer, id("property")) });
    if (params.has("events")) return json(await events(c.env, id("events"), viewer));
    if (params.has("photos")) return json(await photos(c.env, id("photos"), viewer));
    if (params.has("pairings")) return json(await pairings(c.env, viewer, id("pairings")));
    return json(await listProperties(c.env, viewer, params));
  } catch (error) {
    return failure(error);
  }
});

freshMeat.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const payload = await readJson(c.req.raw);
    switch (payload.action) {
      case "lead_view":
        return json(await leadView(c.env, viewer, payload));
      case "remove_photo":
        return json(await removePhoto(c.env, viewer, payload));
      case "seller_candidates":
        return json({
          candidates: await sellerCandidates(c.env, viewer, validateProperty(payload.property)),
        });
      case "add_buyer":
        return json(await addBuyer(c.env, viewer, payload));
      case "search":
        return json(await search(c.env, viewer, validateProperty(payload.property)));
      case "save":
        return json(await saveProperty(c.env, viewer, payload), 201);
      case "update":
        return json(await updateProperty(c.env, viewer, payload));
      case "pair":
        return json(await pair(c.env, viewer, payload));
      default:
        throw new FreshError(400, "Ismeretlen Fresh Meat művelet.");
    }
  } catch (error) {
    return failure(error);
  }
});
