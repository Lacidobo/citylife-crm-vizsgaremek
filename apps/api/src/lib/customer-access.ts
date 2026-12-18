import { BOSS_ID } from "@crm/domain";

export const isBoss = (viewer: { id: string; isBoss?: boolean }): boolean =>
  viewer.isBoss ?? viewer.id === BOSS_ID;
