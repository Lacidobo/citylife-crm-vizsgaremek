import { describe, expect, it } from "vitest";
import { legacyRedirect, notificationPath } from "./links";

describe("notificationPath", () => {
  it("a régi ügyfél-hivatkozást az ügyfélkartonra fordítja", () => {
    expect(notificationPath("/?lead=12")).toBe("/ugyfelek/12");
    expect(notificationPath("/?lead=12&viewing=4")).toBe("/ugyfelek/12");
  });

  it("a reggeli lista hivatkozását az esedékes ügyfelekre fordítja", () => {
    expect(notificationPath("/?filter=due")).toBe("/ugyfelek?due=1");
  });

  it("a v2 útvonalakat változatlanul hagyja", () => {
    expect(notificationPath("/fresh-meat?property=3")).toBe("/fresh-meat?property=3");
    expect(notificationPath("/ugyfelek/5")).toBe("/ugyfelek/5");
    expect(notificationPath("/")).toBe("/");
  });

  it("külső vagy üres címre nem navigál", () => {
    expect(notificationPath("https://example.test/x")).toBeNull();
    expect(notificationPath("//example.test/x")).toBeNull();
    expect(notificationPath("")).toBeNull();
    expect(notificationPath(null)).toBeNull();
  });
});

describe("legacyRedirect", () => {
  it("csak a régi főoldali paraméterekre ad átirányítást", () => {
    expect(legacyRedirect("/", "?lead=7")).toBe("/ugyfelek/7");
    expect(legacyRedirect("/", "?filter=due")).toBe("/ugyfelek?due=1");
    expect(legacyRedirect("/", "?q=x")).toBeNull();
    expect(legacyRedirect("/", "")).toBeNull();
    expect(legacyRedirect("/ugyfelek", "?lead=7")).toBeNull();
  });
});
