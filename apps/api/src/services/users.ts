import { type Db, tables } from "@crm/db";
import { BOSS_ID, trimLower } from "@crm/domain";
import type { Role } from "@crm/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Viewer } from "../types";

type UserRow = typeof tables.crmUsers.$inferSelect;

const normalizeRole = (role: string): Role => (role === "admin" ? "admin" : "sales");

/** A profilkép címe (a kulcs változik feltöltéskor, így a böngésző-gyorsítótár magától frissül). Üres: monogram. */
export const avatarUrlOf = (user: Pick<UserRow, "id" | "avatarKey">): string =>
  user.avatarKey
    ? `/api/profile/avatar/${encodeURIComponent(user.id)}?v=${encodeURIComponent(user.avatarKey.split("/").pop() ?? "")}`
    : "";

/** Hivatalos telefonszám: üres vagy 8–15 számjegy (szóköz, kötőjel, zárójel megengedett). Hibásnál `null`. */
export const officialPhoneOf = (value: string): string | null => {
  const phone = value.replace(/[\s()-]/g, "");
  return !phone || /^\+?[0-9]{8,15}$/.test(phone) ? value.trim() : null;
};

/** Az adatbázis-sorból a munkamenet-felhasználó: az admin mindent láthat és átadhat. */
export function toViewer(user: UserRow, bossId = BOSS_ID): Viewer {
  const role = normalizeRole(user.role);
  return {
    isBoss: user.id === bossId,
    id: user.id,
    name: user.name,
    email: user.email ?? "",
    role,
    canViewAll: user.id === bossId || role === "admin" || user.canViewAll,
    canReassign: role === "admin" || user.canReassign,
    officialPhone: user.officialPhone,
    senderEmail: user.senderEmail,
    avatarUrl: avatarUrlOf(user),
  };
}

/** Aktív felhasználó az e-mail-cím alapján (az alias-térkép előbb azonosítóra képezhet). */
export async function findActiveUserByEmail(
  db: Db,
  email: string,
  aliases: Record<string, string> = {},
): Promise<UserRow | null> {
  const key = trimLower(email);
  if (!key) return null;
  const aliasId = Object.hasOwn(aliases, key) ? aliases[key] : undefined;
  const [row] = await db
    .select()
    .from(tables.crmUsers)
    .where(
      aliasId
        ? and(eq(tables.crmUsers.id, aliasId), eq(tables.crmUsers.active, true))
        : and(eq(tables.crmUsers.email, key), eq(tables.crmUsers.active, true)),
    )
    .limit(1);
  return row ?? null;
}

export async function findActiveUserById(db: Db, id: string): Promise<UserRow | null> {
  const [row] = await db
    .select()
    .from(tables.crmUsers)
    .where(and(eq(tables.crmUsers.id, id), eq(tables.crmUsers.active, true)))
    .limit(1);
  return row ?? null;
}

export async function listUsers(db: Db): Promise<UserRow[]> {
  return db
    .select()
    .from(tables.crmUsers)
    .orderBy(asc(tables.crmUsers.name), asc(tables.crmUsers.id));
}

/** A csapat aktív tagjai a felhasználó-sorokból (felelős-választóhoz). */
export function teamOf(
  users: UserRow[],
): { id: string; name: string; role: Role; avatarUrl: string }[] {
  return users
    .filter((u) => u.active)
    .map((u) => ({
      id: u.id,
      name: u.name,
      role: normalizeRole(u.role),
      avatarUrl: avatarUrlOf(u),
    }));
}

export async function listTeam(db: Db) {
  return teamOf(await listUsers(db));
}

/** Parse-olt alias-térkép; hibás JSON esetén üres (fail-closed: nincs extra hozzáférés). */
export function parseAliases(raw: string | undefined): Record<string, string> {
  try {
    const parsed = JSON.parse(raw || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter(([, v]) => typeof v === "string")
        .map(([k, v]) => [trimLower(k), v as string]),
    );
  } catch {
    return {};
  }
}
