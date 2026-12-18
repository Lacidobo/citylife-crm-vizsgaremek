import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve("public/sw.js"), "utf8");
function worker(current: unknown, setAppBadge = vi.fn().mockResolvedValue(undefined)) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined),
    clearAppBadge = vi.fn().mockResolvedValue(undefined);
  const self = {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(),
    registration: { showNotification },
    navigator: { setAppBadge, clearAppBadge },
    location: { origin: "https://crm.test" },
    clients: { claim: vi.fn(), matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn() },
  };
  const fetch = vi.fn().mockResolvedValue({ ok: !!current, json: async () => current });
  runInNewContext(source, { self, fetch, URL });
  return {
    showNotification,
    setAppBadge,
    clearAppBadge,
    fire: async (data: unknown) => {
      let done: Promise<unknown> = Promise.resolve();
      listeners.push?.({
        data: { json: () => data },
        waitUntil: (p: Promise<unknown>) => {
          done = p;
        },
      });
      await done;
    },
  };
}
describe("push worker badge and account isolation", () => {
  it("reads fresh unresolved count instead of stale push count", async () => {
    const w = worker({ userId: "a", attentionCount: 7 });
    await w.fire({ userId: "a", badge: 99, title: "Meeting", body: "Saját adat" });
    expect(w.setAppBadge).toHaveBeenCalledWith(7);
    expect(w.showNotification).toHaveBeenCalledWith(
      "Meeting",
      expect.objectContaining({ body: "Saját adat" }),
    );
  });
  it("zero clears rather than setting a false 1 badge", async () => {
    const w = worker({ userId: "a", attentionCount: 0 });
    await w.fire({ userId: "a", badge: 0 });
    expect(w.clearAppBadge).toHaveBeenCalledOnce();
    expect(w.setAppBadge).not.toHaveBeenCalled();
  });
  it("another user's queued push never reveals its body", async () => {
    const w = worker({ userId: "b", attentionCount: 2 });
    await w.fire({ userId: "a", title: "Titkos", body: "Ügyfél telefonszáma" });
    expect(w.showNotification).toHaveBeenCalledWith(
      "City Life Ügyfélfolyamat",
      expect.objectContaining({ data: { url: "/" } }),
    );
    expect(JSON.stringify(w.showNotification.mock.calls)).not.toContain("Ügyfél telefonszáma");
  });
  it("auth expiry/offline keeps personal content out of the fallback", async () => {
    const w = worker(null);
    await w.fire({ userId: "a", body: "Titkos" });
    expect(JSON.stringify(w.showNotification.mock.calls)).not.toContain("Titkos");
    expect(w.clearAppBadge).toHaveBeenCalledOnce();
  });
  it("badge rejection still delivers a visible push", async () => {
    const w = worker(
      { userId: "a", attentionCount: 1 },
      vi.fn().mockRejectedValue(new Error("denied")),
    );
    await w.fire({ userId: "a" });
    expect(w.showNotification).toHaveBeenCalledOnce();
  });
  it("external navigation cannot be injected through a push", async () => {
    const w = worker({ userId: "a", attentionCount: 1 });
    await w.fire({ userId: "a", url: "https://evil.test" });
    expect(w.showNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ data: { url: "/" } }),
    );
  });
});
