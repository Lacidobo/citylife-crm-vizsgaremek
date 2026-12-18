import { afterEach, describe, expect, it, vi } from "vitest";
import { checkedCalendarUrl, openInCalendar } from "./calendar-target";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
  document.querySelectorAll("iframe").forEach((frame) => {
    frame.remove();
  });
});
describe("külső naptár: a CRM maradjon meg", () => {
  it("az eszköz naptárát a meglévő lapból nyitja meg, külön üres lap nélkül", async () => {
    const tab = { opener: window };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const before = window.location.href;
    const path = "/api/office-bookings/one/calendar?target=apple&open=1";
    expect(await openInCalendar("apple", () => path, { openOnDevice: true })).toBeNull();
    expect(open).toHaveBeenCalledWith(new URL(path, window.location.origin).href, "_self");
    expect(tab.opener).toBe(window);
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
    expect(window.location.href).toBe(before);
  });
  it("blokkolt vagy aszinkron eszköznaptár-megnyitásnál valódi kattintható linket ad", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const path = "/api/office-bookings/one/calendar?target=apple&open=1";
    const expected = { target: "apple", url: new URL(path, window.location.origin).href };
    expect(await openInCalendar("apple", () => path, { openOnDevice: true })).toEqual(expected);
    open.mockClear();
    expect(await openInCalendar("apple", async () => path, { openOnDevice: true })).toEqual(
      expected,
    );
    expect(open).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
  });
  it("szinkron Google-link közvetlenül a valódi címet nyitja, nem üres lapot", async () => {
    const tab = { opener: window };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const url = "https://calendar.google.com/calendar/render?action=TEMPLATE";
    expect(await openInCalendar("google", () => url)).toBeNull();
    expect(open).toHaveBeenCalledWith(url, "_blank");
    expect(tab.opener).toBeNull();
  });
  it("aszinkron Google-előkészítés valódi kattintható linket kér, nem nyit üres lapot", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const url = "https://calendar.google.com/calendar/render?action=TEMPLATE";
    const before = window.location.href;
    expect(await openInCalendar("google", async () => url)).toEqual({ target: "google", url });
    expect(open).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
  });
  it("blokkolt felugró ablak esetén sem navigálja el a CRM-et", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    const before = window.location.href;
    const url = "https://calendar.google.com/calendar/render?action=TEMPLATE";
    expect(await openInCalendar("google", () => url)).toEqual({ target: "google", url });
    expect(window.location.href).toBe(before);
  });
  it("Apple-mentés a CRM megőrzésével, új lap nélkül, letöltési célra megy", async () => {
    vi.useFakeTimers();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe("citylife-esemeny.ics");
      expect(this.target).toMatch(/^crm-calendar-/);
      expect(document.querySelector(`iframe[name="${this.target}"]`)).not.toBeNull();
    });
    const before = window.location.href;
    expect(
      await openInCalendar("apple", () => "/api/office-bookings/one/calendar?target=apple"),
    ).toBeNull();
    expect(click).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
    vi.advanceTimersByTime(60_000);
    expect(document.querySelector("iframe")).toBeNull();
  });
  it("előkészítési hiba nem hagy hátra böngészőlapot", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await expect(
      openInCalendar("google", async () => {
        throw new Error("Hiba");
      }),
    ).rejects.toThrow("Hiba");
    expect(open).not.toHaveBeenCalled();
  });
  it("külső vagy szkript URL nem fogadható el ICS-ként", () => {
    expect(() => checkedCalendarUrl("apple", "https://evil.test/a.ics")).toThrow();
    expect(() => checkedCalendarUrl("google", "javascript:alert(1)")).toThrow();
  });
});
