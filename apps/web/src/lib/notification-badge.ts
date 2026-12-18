import { api } from "../api/client";
import { unsubscribePush } from "./push";

type BadgeNavigator = Pick<Navigator, "userAgent"> & {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export async function updateNotificationBadge(count: number, target: BadgeNavigator = navigator) {
  try {
    if (count > 0) await target.setAppBadge?.(count);
    else if (target.clearAppBadge) await target.clearAppBadge();
    else await target.setAppBadge?.(0);
  } catch {
    // Unsupported/denied platform behavior never prevents access to the CRM inbox.
  }
}

export async function clearNotificationDevice() {
  await updateNotificationBadge(0);
  try {
    // Unsubscribe the browser endpoint so a signed-out account cannot deliver queued client data.
    const endpoint = await unsubscribePush();
    if (endpoint) await api("/api/notifications", { body: { action: "unsubscribe", endpoint } });
  } catch {
    // Signing out must still work when offline or when push permission was revoked.
  }
}
