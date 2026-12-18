// Push-feliratkozás a Notification API és a szolgáltatásmunkás segítségével.
// A VAPID nyilvános kulcsot a /api/notifications válasz adja.

export const pushSupported = (): boolean =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

/** `AQAB…` base64url → Uint8Array az `applicationServerKey` számára. */
function keyBytes(base64: string): Uint8Array {
  const padded = base64
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const raw = window.atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

/**
 * A `register()` az aktiválás előtt feloldódik. A `pushManager.subscribe()` ilyenkor
 * `Subscription failed - no active Service Worker` hibát dob, ezért megvárjuk az aktív munkást.
 * A már létező, de még nem aktív regisztrációt sem szabad rögtön visszaadni.
 */
async function registration(): Promise<ServiceWorkerRegistration> {
  const registered = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  // Az `active` mező már „activating” állapotban is kitöltött; a feliratkozás csak „activated”-nél megy.
  const worker = registered.installing ?? registered.waiting ?? registered.active;
  if (worker?.state === "activated") return registered;
  if (!worker) {
    throw new Error(
      "A szolgáltatásmunkás nem indult el. Töltsd újra az oldalt, majd próbáld újra.",
    );
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      worker.removeEventListener("statechange", onState);
      reject(
        new Error("A szolgáltatásmunkás nem indult el. Töltsd újra az oldalt, majd próbáld újra."),
      );
    }, 15_000);
    const onState = () => {
      if (worker.state === "activated" || registered.active?.state === "activated") {
        window.clearTimeout(timer);
        worker.removeEventListener("statechange", onState);
        resolve();
      } else if (worker.state === "redundant") {
        window.clearTimeout(timer);
        worker.removeEventListener("statechange", onState);
        reject(
          new Error(
            "A szolgáltatásmunkás nem tudott elindulni. Töltsd újra az oldalt, majd próbáld újra.",
          ),
        );
      }
    };
    worker.addEventListener("statechange", onState);
    onState();
  });
  return registered;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function currentPushSubscription(): Promise<PushSubscriptionPayload | null> {
  if (!pushSupported()) return null;
  const worker = await navigator.serviceWorker.getRegistration("/");
  const subscription = await worker?.pushManager.getSubscription();
  return subscription ? serialize(subscription) : null;
}

function serialize(subscription: PushSubscription): PushSubscriptionPayload {
  const json = subscription.toJSON();
  return {
    endpoint: json.endpoint ?? subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  };
}

export async function subscribePush(publicKey: string): Promise<PushSubscriptionPayload> {
  if (!pushSupported()) throw new Error("Ez a böngésző nem támogatja a push-értesítéseket.");
  if (!publicKey) throw new Error("A szerveren nincs beállítva a push nyilvános kulcsa.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Az értesítések engedélyezése szükséges a push bekapcsolásához.");
  const worker = await registration();
  const existing = await worker.pushManager.getSubscription();
  const subscription =
    existing ??
    (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey) as BufferSource,
    }));
  return serialize(subscription);
}

export async function unsubscribePush(): Promise<string> {
  if (!pushSupported()) return "";
  const worker = await navigator.serviceWorker.getRegistration("/");
  const subscription = await worker?.pushManager.getSubscription();
  if (!subscription) return "";
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  return endpoint;
}
