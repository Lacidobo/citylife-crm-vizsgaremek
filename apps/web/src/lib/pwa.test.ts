import { afterEach, describe, expect, it, vi } from "vitest";
import { closePdf, currentPdf, handlePdfLinkClick, openPdf } from "./pdf-viewer";
import { isIosDevice, needsHomeScreenForPush, shouldUseInAppPdfViewer } from "./pwa";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36";

function setDevice(userAgent: string, touchPoints = 0, standalone = false) {
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints: touchPoints, standalone });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
}

afterEach(() => {
  closePdf();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("eszközfelismerés", () => {
  it("iPhone és érintőképernyős Mac (iPadOS) iOS, az asztali Mac és a Windows nem", () => {
    expect(isIosDevice(IPHONE, 5)).toBe(true);
    expect(isIosDevice(MAC, 5)).toBe(true);
    expect(isIosDevice(MAC, 0)).toBe(false);
    expect(isIosDevice(WINDOWS, 0)).toBe(false);
  });

  it("iPhone-on a push csak a Főképernyőre kitett alkalmazásban érhető el", () => {
    setDevice(IPHONE, 5, false);
    expect(needsHomeScreenForPush()).toBe(true);
    setDevice(IPHONE, 5, true);
    expect(needsHomeScreenForPush()).toBe(false);
    setDevice(WINDOWS);
    expect(needsHomeScreenForPush()).toBe(false);
  });

  it("a beépített PDF-nézegető iPhone-on és telepített alkalmazásban kell", () => {
    setDevice(IPHONE, 5);
    expect(shouldUseInAppPdfViewer()).toBe(true);
    setDevice(WINDOWS, 0, true);
    expect(shouldUseInAppPdfViewer()).toBe(true);
    setDevice(WINDOWS);
    expect(shouldUseInAppPdfViewer()).toBe(false);
  });
});

describe("PDF megnyitása", () => {
  it("asztali böngészőben új lapon nyílik, a nézegető üres marad", () => {
    setDevice(WINDOWS);
    const open = vi.fn();
    vi.stubGlobal("window", { open, matchMedia: () => ({ matches: false }) });
    openPdf("/api/x.pdf", "X");
    expect(open).toHaveBeenCalledWith("/api/x.pdf", "_blank", "noopener,noreferrer");
    expect(currentPdf()).toBeNull();
  });

  it("iPhone-on a nézegetőben nyílik, és bezárható", () => {
    setDevice(IPHONE, 5);
    const open = vi.fn();
    vi.stubGlobal("window", { open, matchMedia: () => ({ matches: false }) });
    openPdf("/api/x.pdf", "X");
    expect(open).not.toHaveBeenCalled();
    expect(currentPdf()).toEqual({ url: "/api/x.pdf", title: "X" });
    closePdf();
    expect(currentPdf()).toBeNull();
  });

  it("a hivatkozás kattintását csak nézegetős módban szakítja meg", () => {
    const event = { preventDefault: vi.fn() };
    setDevice(WINDOWS);
    handlePdfLinkClick(event, "/api/x.pdf");
    expect(event.preventDefault).not.toHaveBeenCalled();
    setDevice(IPHONE, 5);
    vi.stubGlobal("window", { open: vi.fn(), matchMedia: () => ({ matches: false }) });
    handlePdfLinkClick(event, "/api/x.pdf", "X");
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(currentPdf()).toEqual({ url: "/api/x.pdf", title: "X" });
  });
});
