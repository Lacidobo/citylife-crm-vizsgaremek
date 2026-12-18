// The existing push worker stays responsible for visible notifications and clicks.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function badge(count) {
  try {
    if (count > 0) await self.navigator.setAppBadge?.(count);
    else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
    else await self.navigator.setAppBadge?.(0);
  } catch {
    // A denied/unsupported badge must never suppress the visible push.
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data;
      try {
        data = event.data?.json() ?? {};
      } catch {
        data = {};
      }
      let current;
      try {
        // Fetch the current authenticated account and count: queued push counts can be stale.
        const response = await fetch("/api/notifications", {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
        });
        if (response.ok) current = await response.json();
      } catch {
        /* Offline/auth expiry: only a generic, non-sensitive notification is safe. */
      }
      const sameUser = !!current?.userId && current.userId === data.userId;
      await badge(current?.userId ? current.attentionCount : 0);
      // Old-account pushes must not expose their body after logout/account switching.
      const title = sameUser
        ? data.title || "City Life Ügyfélfolyamat"
        : "City Life Ügyfélfolyamat";
      const body = sameUser
        ? data.body || ""
        : "Nyisd meg a CRM-et az értesítéseid ellenőrzéséhez.";
      const raw = sameUser ? data.url : "/";
      let url = "/";
      try {
        const parsed = new URL(raw || "/", self.location.origin);
        if (parsed.origin === self.location.origin) url = parsed.pathname + parsed.search;
      } catch {
        /* Keep the same-origin fallback. */
      }
      await self.registration.showNotification(title, {
        body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: data.tag || "citylife-crm",
        data: { url },
      });
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) client.postMessage({ type: "notifications-changed" });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const parsed = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = parsed.origin === self.location.origin ? parsed.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
