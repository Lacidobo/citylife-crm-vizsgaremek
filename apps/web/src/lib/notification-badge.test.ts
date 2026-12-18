import { afterEach, describe, expect, it, vi } from "vitest";
import { updateNotificationBadge } from "./notification-badge";

afterEach(() => vi.restoreAllMocks());
describe("PWA notification badge", () => {
  it("uses the unresolved count on supported platforms", async () => {
    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    await updateNotificationBadge(7, { userAgent: "iPhone", setAppBadge });
    expect(setAppBadge).toHaveBeenCalledWith(7);
  });
  it("zero clears the icon", async () => {
    const clearAppBadge = vi.fn().mockResolvedValue(undefined);
    await updateNotificationBadge(0, { userAgent: "iPhone", clearAppBadge });
    expect(clearAppBadge).toHaveBeenCalledOnce();
  });
  it("supports clearing with setAppBadge(0)", async () => {
    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    await updateNotificationBadge(0, { userAgent: "iPhone", setAppBadge });
    expect(setAppBadge).toHaveBeenCalledWith(0);
  });
  it("unsupported environments are safe", async () => {
    await expect(updateNotificationBadge(5, { userAgent: "iPhone" })).resolves.toBeUndefined();
  });
  it("denied permission does not break the inbox", async () => {
    await expect(
      updateNotificationBadge(5, {
        userAgent: "iPhone",
        setAppBadge: vi.fn().mockRejectedValue(new Error("denied")),
      }),
    ).resolves.toBeUndefined();
  });
});
