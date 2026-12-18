/** Felhasználónként kapcsolható funkciók a `CRM_FEATURE_FLAGS` változóból: `{ "név": { "enabled": true, "userIds": ["id"] } }`. */
export function featureEnabled(raw: string | undefined, feature: string, userId: string): boolean {
  try {
    const flag = JSON.parse(raw || "{}")?.[feature];
    if (flag?.enabled !== true || !Array.isArray(flag.userIds)) return false;
    return flag.userIds.some(
      (id: unknown) => typeof id === "string" && /^[a-z0-9_-]{1,80}$/.test(id) && id === userId,
    );
  } catch {
    return false; // hibás konfiguráció: fail-closed
  }
}
