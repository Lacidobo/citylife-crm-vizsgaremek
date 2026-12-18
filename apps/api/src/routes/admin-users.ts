// /api/admin/users: munkatársak kezelése (csak admin).

import { createDb, tables } from "@crm/db";
import {
  BOSS_ID,
  DomainError,
  fold,
  isValidEmail,
  normalizeServiceProvider,
  senderEmailOf,
  serviceProviderOf,
  trimLower,
} from "@crm/domain";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { logAdminEvent } from "../services/admin-log";
import { avatarUrlOf, listUsers, officialPhoneOf } from "../services/users";
import type { AppEnv } from "../types";

export const adminUsers = new Hono<AppEnv>();

const NOT_ADMIN = "A Munkatársak kezelőfelületet csak admin jogosultságú felhasználó használhatja.";
const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status });

const text = (source: Record<string, unknown>, key: string) => String(source[key] ?? "").trim();
const flag = (source: Record<string, unknown>, key: string, fallback = false) => {
  const v = source[key];
  return v === true || v === 1 || v === "1" || v === "true"
    ? true
    : v === false || v === 0 || v === "0" || v === "false"
      ? false
      : fallback;
};
const roleOf = (value: string) => (value === "admin" || value === "sales" ? value : null);
const ROLE_NAME: Record<string, string> = { admin: "admin", sales: "értékesítő" };

/** Az admin felületen látható mezők változásai a naplóhoz (régi → új). */
function changes(before: UserRow, after: Partial<UserRow>) {
  const out: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of [
    "name",
    "email",
    "role",
    "active",
    "canViewAll",
    "canReassign",
    "officialPhone",
    "senderEmail",
    "serviceProviderJson",
  ] as const) {
    if (key in after && after[key] !== before[key])
      out[key] = { before: before[key], after: after[key] };
  }
  return out;
}

type UserRow = typeof tables.crmUsers.$inferSelect;
const present = (u: UserRow) => ({
  id: u.id,
  name: u.name,
  email: u.email || "",
  role: u.role === "admin" ? "admin" : "sales",
  active: u.active,
  canViewAll: u.canViewAll,
  canReassign: u.canReassign,
  officialPhone: u.officialPhone,
  senderEmail: u.senderEmail,
  serviceProvider: serviceProviderOf(u.serviceProviderJson),
  avatarUrl: avatarUrlOf(u),
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

adminUsers.use("*", async (c, next) => {
  if (c.get("viewer").role !== "admin") return fail(403, NOT_ADMIN);
  return next();
});

async function overview(db: ReturnType<typeof createDb>, currentUserId: string) {
  return { currentUserId, users: (await listUsers(db)).map(present), invitationPath: "/" };
}

adminUsers.get("/", async (c) => {
  try {
    return Response.json(await overview(createDb(c.env.DB), c.get("viewer").id), {
      headers: noStore,
    });
  } catch (error) {
    if (error instanceof DomainError) return fail(error.status, error.message);
    console.error("User administration read failed", error);
    return fail(500, "A munkatársak adatai most nem tölthetők be.");
  }
});

adminUsers.post("/", async (c) => {
  try {
    const actor = c.get("viewer");
    const db = createDb(c.env.DB);
    const u = tables.crmUsers;
    const body = (await c.req.json()) as Record<string, unknown>;
    const action = text(body, "action");
    const now = new Date().toISOString();
    const emailTaken = async (email: string, exceptId = "") => {
      const [row] = await db.select({ id: u.id }).from(u).where(eq(u.email, email)).limit(1);
      return !!(row && row.id !== exceptId);
    };
    const otherActiveAdmins = async (exceptId: string) =>
      (
        await db
          .select({ id: u.id })
          .from(u)
          .where(and(eq(u.role, "admin"), eq(u.active, true)))
      ).filter((row) => row.id !== exceptId).length;

    if (action === "create_user") {
      const name = text(body, "name");
      const email = trimLower(text(body, "email"));
      const role = roleOf(text(body, "role"));
      const active = flag(body, "active", true);
      const officialPhone = officialPhoneOf(text(body, "officialPhone"));
      const senderEmail = senderEmailOf(body.senderEmail ?? "");
      if (senderEmail === null)
        return fail(400, "Adj meg érvényes @city-life.hu feladói e-mail-címet.");
      if (!name) return fail(400, "A teljes név megadása kötelező.");
      if (!isValidEmail(email)) return fail(400, "Adj meg érvényes Google-fiók e-mail-címet.");
      if (!role) return fail(400, "Válassz szerepkört.");
      if (officialPhone === null) return fail(400, "A hivatalos telefonszám formátuma hibás.");
      const canViewAll = flag(body, "canViewAll", role === "admin");
      const canReassign = flag(body, "canReassign", role === "admin");
      if (await emailTaken(email))
        return fail(409, "Ez az e-mail-cím már szerepel a felhasználók között.");
      const placeholder = (await listUsers(db)).find(
        (row) => !row.email && fold(row.name) === fold(name),
      );
      const fields = {
        name,
        email,
        role,
        active,
        canViewAll,
        canReassign,
        officialPhone,
        senderEmail,
      };
      const id =
        placeholder?.id ??
        `${fold(name).replace(/\s+/g, "-") || "munkatars"}-${crypto.randomUUID().slice(0, 8)}`;
      if (placeholder) {
        await db
          .update(u)
          .set({ ...fields, updatedAt: now })
          .where(eq(u.id, placeholder.id));
      } else {
        await db.insert(u).values({ id, ...fields, updatedAt: now });
      }
      await logAdminEvent(c.env.DB, actor, {
        action: "user_create",
        targetType: "user",
        targetId: id,
        summary: `${name} felvéve (${ROLE_NAME[role]}, ${email})`,
        details: { fields, reusedPlaceholder: !!placeholder },
      });
      return Response.json(await overview(db, actor.id), { status: 201, headers: noStore });
    }

    const userId = text(body, "userId");
    if (!userId) return fail(400, "A felhasználó azonosítója hiányzik.");
    const [target] = await db.select().from(u).where(eq(u.id, userId)).limit(1);
    if (!target) return fail(404, "A felhasználó nem található.");

    if (action === "toggle_user") {
      const active = !target.active;
      if (target.id === actor.id && !active)
        return fail(400, "A saját admin-hozzáférésedet nem inaktiválhatod.");
      if (active && !target.email)
        return fail(400, "Aktiválás előtt add meg a kolléga Google-fiókjának e-mail-címét.");
      if (!active && target.role === "admin" && (await otherActiveAdmins(target.id)) === 0)
        return fail(400, "Az utolsó aktív admin nem inaktiválható.");
      await db.update(u).set({ active, updatedAt: now }).where(eq(u.id, target.id));
      await logAdminEvent(c.env.DB, actor, {
        action: active ? "user_activate" : "user_deactivate",
        targetType: "user",
        targetId: target.id,
        summary: `${target.name} hozzáférése ${active ? "aktiválva" : "inaktiválva"}`,
        details: { active: { before: target.active, after: active } },
      });
      return Response.json(await overview(db, actor.id), { headers: noStore });
    }

    if (action === "update_user") {
      const serviceProvider =
        "serviceProvider" in body
          ? normalizeServiceProvider(body.serviceProvider)
          : serviceProviderOf(target.serviceProviderJson);
      if (serviceProvider?.legalForm === "company" && target.id !== (c.env.CRM_BOSS_ID || BOSS_ID))
        return fail(400, "Csak a vezető szerepelhet Kft.-s szolgáltatóként.");
      const name = text(body, "name");
      const email = trimLower(text(body, "email"));
      const role = roleOf(text(body, "role"));
      const active = flag(body, "active", target.active);
      const canViewAll = flag(body, "canViewAll", target.canViewAll);
      const canReassign = flag(body, "canReassign", target.canReassign);
      const senderEmail =
        "senderEmail" in body ? senderEmailOf(body.senderEmail) : target.senderEmail;
      if (senderEmail === null)
        return fail(400, "Adj meg érvényes @city-life.hu feladói e-mail-címet.");
      const officialPhone =
        "officialPhone" in body
          ? officialPhoneOf(text(body, "officialPhone"))
          : target.officialPhone;
      if (!name) return fail(400, "A teljes név megadása kötelező.");
      if (officialPhone === null) return fail(400, "A hivatalos telefonszám formátuma hibás.");
      if (email && !isValidEmail(email))
        return fail(400, "Adj meg érvényes Google-fiók e-mail-címet.");
      if (active && !email)
        return fail(400, "Aktív felhasználónál kötelező a Google-fiók e-mail-címe.");
      if (!role) return fail(400, "Válassz szerepkört.");
      if (email && (await emailTaken(email, target.id)))
        return fail(409, "Ez az e-mail-cím már szerepel a felhasználók között.");
      if (target.id === actor.id && (email !== target.email || role !== "admin" || !active)) {
        return fail(
          400,
          "A saját e-mail-címedet, admin szerepkörödet és aktív státuszodat ezen az oldalon nem módosíthatod.",
        );
      }
      if (
        target.role === "admin" &&
        target.active &&
        (role !== "admin" || !active) &&
        (await otherActiveAdmins(target.id)) === 0
      ) {
        return fail(400, "Az utolsó aktív admin szerepköre vagy státusza nem módosítható.");
      }
      const next = {
        name,
        email: email || null,
        role,
        active,
        canViewAll,
        canReassign,
        officialPhone,
        senderEmail,
        serviceProviderJson: serviceProvider ? JSON.stringify(serviceProvider) : "",
      };
      const diff = changes(target, next);
      await db
        .update(u)
        .set({ ...next, updatedAt: now })
        .where(eq(u.id, target.id));
      if (Object.keys(diff).length)
        await logAdminEvent(c.env.DB, actor, {
          action: "user_update",
          targetType: "user",
          targetId: target.id,
          summary: `${name} adatai módosítva (${Object.keys(diff).join(", ")})`,
          details: diff,
        });
      return Response.json(await overview(db, actor.id), { headers: noStore });
    }

    return fail(400, "Ismeretlen felhasználókezelési művelet.");
  } catch (error) {
    if (error instanceof DomainError) return fail(error.status, error.message);
    console.error("User administration write failed", error);
    return fail(500, "A felhasználó módosítása most nem sikerült.");
  }
});
