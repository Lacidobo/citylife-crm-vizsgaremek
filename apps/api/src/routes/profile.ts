// /api/profile: a bejelentkezett felhasználó saját beállításai (hivatalos telefonszám, profilkép).
// Csak a saját sort írja; a név, szerepkör és jogosultságok továbbra is az admin felületen módosíthatók.

import { createDb, tables } from "@crm/db";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { findActiveUserById, officialPhoneOf, toViewer } from "../services/users";
import type { AppEnv } from "../types";

export const profile = new Hono<AppEnv>();

/** A kliens 256×256-ra kicsinyít, így ez bőven elég; nagyobb fájl hibás vagy nem a mi kliensünkből jön. */
export const AVATAR_MAX_BYTES = 512 * 1024;

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** A kép típusa a fájl első bájtjaiból (a Content-Type fejlécben nem bízunk). */
export function imageTypeOf(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

profile.post("/", async (c) => {
  const viewer = c.get("viewer");
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const officialPhone = officialPhoneOf(String(body.officialPhone ?? ""));
  if (officialPhone === null) return fail(400, "A hivatalos telefonszám formátuma hibás.");
  const db = createDb(c.env.DB);
  await db
    .update(tables.crmUsers)
    .set({ officialPhone, updatedAt: new Date().toISOString() })
    .where(eq(tables.crmUsers.id, viewer.id));
  const user = await findActiveUserById(db, viewer.id);
  return Response.json({ viewer: user ? toViewer(user) : viewer });
});

profile.put("/avatar", async (c) => {
  const viewer = c.get("viewer");
  const declared = Number(c.req.header("Content-Length") ?? 0);
  if (declared > AVATAR_MAX_BYTES) return fail(413, "A kép túl nagy (legfeljebb 512 KB).");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length) return fail(400, "Hiányzik a kép.");
  if (bytes.length > AVATAR_MAX_BYTES) return fail(413, "A kép túl nagy (legfeljebb 512 KB).");
  const type = imageTypeOf(bytes);
  if (!type) return fail(415, "Csak JPEG, PNG vagy WebP kép tölthető fel.");

  const db = createDb(c.env.DB);
  const before = await findActiveUserById(db, viewer.id);
  if (!before) return fail(404, "A felhasználó nem található.");
  const key = `avatars/${viewer.id}/${Date.now()}.${EXT[type]}`;
  await c.env.DOCUMENTS.put(key, bytes, { httpMetadata: { contentType: type } });
  await db
    .update(tables.crmUsers)
    .set({ avatarKey: key, updatedAt: new Date().toISOString() })
    .where(eq(tables.crmUsers.id, viewer.id));
  if (before.avatarKey && before.avatarKey !== key)
    await c.env.DOCUMENTS.delete(before.avatarKey).catch(() => undefined);
  return Response.json({ viewer: toViewer({ ...before, avatarKey: key }) });
});

profile.delete("/avatar", async (c) => {
  const viewer = c.get("viewer");
  const db = createDb(c.env.DB);
  const before = await findActiveUserById(db, viewer.id);
  if (!before) return fail(404, "A felhasználó nem található.");
  await db
    .update(tables.crmUsers)
    .set({ avatarKey: "", updatedAt: new Date().toISOString() })
    .where(eq(tables.crmUsers.id, viewer.id));
  if (before.avatarKey) await c.env.DOCUMENTS.delete(before.avatarKey).catch(() => undefined);
  return Response.json({ viewer: toViewer({ ...before, avatarKey: "" }) });
});

/** Bármely bejelentkezett munkatárs profilképe (a csapatlistákhoz). */
profile.get("/avatar/:userId", async (c) => {
  const [user] = await createDb(c.env.DB)
    .select({ avatarKey: tables.crmUsers.avatarKey })
    .from(tables.crmUsers)
    .where(eq(tables.crmUsers.id, c.req.param("userId")))
    .limit(1);
  if (!user?.avatarKey) return fail(404, "Nincs profilkép.");
  const object = await c.env.DOCUMENTS.get(user.avatarKey);
  if (!object) return fail(404, "Nincs profilkép.");
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "image/jpeg",
      // A cím a kulccsal változik (`?v=`), így a böngésző nyugodtan gyorsítótárazhat.
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
