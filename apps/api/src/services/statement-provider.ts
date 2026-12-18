import { type Db, tables } from "@crm/db";
import {
  BOSS_ID,
  DomainError,
  type StatementProvider,
  senderEmailOf,
  serviceProviderOf,
  statementProviderIssues,
} from "@crm/domain";
import { and, asc, eq } from "drizzle-orm";
import type { Viewer } from "../types";

type User = typeof tables.crmUsers.$inferSelect;

export function providerSnapshot(user: User): StatementProvider | null {
  const profile = serviceProviderOf(user.serviceProviderJson);
  if (!profile) return null;
  return {
    ...profile,
    userId: user.id,
    contactName: user.name,
    email: senderEmailOf(user.senderEmail || user.email || "") || "",
    phone: user.officialPhone.trim(),
  };
}

export async function statementProviders(
  db: Db,
  viewer: Viewer,
  defaultUserId: string,
  bossId = BOSS_ID,
) {
  const canChooseOther = viewer.id === bossId && viewer.canViewAll;
  const users = await db
    .select()
    .from(tables.crmUsers)
    .where(
      canChooseOther
        ? eq(tables.crmUsers.active, true)
        : and(eq(tables.crmUsers.active, true), eq(tables.crmUsers.id, viewer.id)),
    )
    .orderBy(asc(tables.crmUsers.name), asc(tables.crmUsers.id));
  const providers = users.map((user) => {
    const profile = providerSnapshot(user);
    return { userId: user.id, name: user.name, profile, issues: statementProviderIssues(profile) };
  });
  return {
    providers,
    defaultUserId: providers.some((row) => row.userId === defaultUserId)
      ? defaultUserId
      : viewer.id,
  };
}

export async function resolveStatementProvider(
  db: Db,
  viewer: Viewer,
  userId: string,
  bossId = BOSS_ID,
): Promise<StatementProvider | null> {
  if (userId !== viewer.id && !(viewer.id === bossId && viewer.canViewAll))
    throw new DomainError(403, "Más munkatárs szolgáltatói profilját nem választhatod.");
  const [user] = await db
    .select()
    .from(tables.crmUsers)
    .where(and(eq(tables.crmUsers.id, userId), eq(tables.crmUsers.active, true)))
    .limit(1);
  if (!user) throw new DomainError(400, "Válassz aktív közreműködő értékesítőt.");
  const profile = providerSnapshot(user);
  if (profile?.legalForm === "company" && user.id !== bossId)
    throw new DomainError(400, "Csak a vezető szerepelhet Kft.-s szolgáltatóként.");
  return profile;
}

export function assertStatementProvider(
  provider: StatementProvider | null,
): asserts provider is StatementProvider {
  const issues = statementProviderIssues(provider);
  if (issues.length)
    throw new DomainError(400, `Hiányzó szolgáltatói adatok: ${issues.join(", ")}.`);
}
