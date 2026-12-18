// Használati idő mérése a böngészőben: hello → 15 másodperces szívverések → kijelentkezés.
// A szerver 30 másodperces vödrökben számol, ezért a szívverés a legutóbbi 30 másodperc aktív
// intervallumait küldi el. A mérés hibája soha nem akadályozhatja a CRM használatát.
import { useEffect } from "react";

interface HelloResponse {
  sequence: number;
  deviceId: string;
  idleMs: number;
  heartbeatMs: number;
  admin: boolean;
  menus: string[];
}

interface Segment {
  start: number;
  end: number;
}

const DEVICE_KEY = "crm_usage_device";
const TAB_KEY = "crm_usage_tab";

/** Tartós eszköz- és lapazonosító (UUID a szerver ellenőrzése szerint). */
function storedId(storage: Storage | undefined, key: string): string {
  let existing: string | null = null;
  try {
    existing = storage?.getItem(key) ?? null;
  } catch {
    existing = null;
  }
  if (existing && /^[a-f0-9-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  try {
    storage?.setItem(key, id);
  } catch {
    // Privát módban a tárhely nem írható; az azonosító a lap élettartamáig él.
  }
  return id;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** A mérési kérés; a hibákat csendben elnyeli (a mérés nem kritikus funkció). */
async function post(body: unknown): Promise<Response | null> {
  try {
    return await fetch("/api/crm-audit/usage", json(body));
  } catch {
    return null;
  }
}

function beacon(body: unknown): void {
  try {
    const blob = new Blob([JSON.stringify(body)], { type: "application/json" });
    navigator.sendBeacon("/api/crm-audit/usage", blob);
  } catch {
    // Bezáráskor már nincs lehetőség hibakezelésre.
  }
}

/** Mérés indítása a bejelentkezett felhasználónak; a lap láthatóságát és fókuszát követi. */
export function useUsageTracking(enabled: boolean): void {
  useEffect(() => {
    // Tesztkörnyezetben nincs valódi használat, ne küldjünk mérést.
    if (!enabled || import.meta.env.MODE === "test") return;
    let disposed = false;
    let sequence = 0;
    let idleMs = 180_000;
    let heartbeatMs = 15_000;
    let timer: number | null = null;
    let sessionAlive = false;

    const deviceId = storedId(window.localStorage, DEVICE_KEY);
    const tabId = storedId(window.sessionStorage, TAB_KEY);

    let currentStart: number | null = null;
    let segments: Segment[] = [];
    let lastInteraction = 0;

    const focusable = () => document.visibilityState === "visible" && document.hasFocus();

    const open = () => {
      if (currentStart === null && focusable()) currentStart = Date.now();
    };
    const close = () => {
      if (currentStart === null) return;
      const now = Date.now();
      if (now > currentStart) segments.push({ start: currentStart, end: now });
      currentStart = null;
    };

    /** A legutóbbi 30 másodpercre vágott, összefüggő intervallumok. */
    const collect = (now: number): Segment[] => {
      if (currentStart !== null) {
        segments.push({ start: currentStart, end: now });
        currentStart = now;
      }
      const clipped = segments
        .map((segment) => ({
          start: Math.max(segment.start, now - 30_000),
          end: Math.min(segment.end, now),
        }))
        .filter((segment) => segment.end > segment.start)
        .sort((a, b) => a.start - b.start);
      segments = [];
      const merged: Segment[] = [];
      for (const segment of clipped) {
        const last = merged.at(-1);
        if (last && segment.start <= last.end + 250) last.end = Math.max(last.end, segment.end);
        else merged.push({ ...segment });
      }
      return merged.slice(-8);
    };

    const beat = async () => {
      if (!sessionAlive || disposed) return;
      const now = Date.now();
      const list = collect(now);
      const interacted = lastInteraction > 0 && now - lastInteraction <= idleMs;
      const response = await post({
        action: "heartbeat",
        tabId,
        sequence: sequence + 1,
        visible: document.visibilityState === "visible",
        focused: document.hasFocus(),
        interacted,
        ...(interacted ? { interactionAgeMs: Math.max(0, now - lastInteraction) } : {}),
        segments: list.map((segment) => ({
          startAgeMs: Math.max(0, now - segment.start),
          endAgeMs: Math.max(0, now - segment.end),
        })),
      });
      if (!response) return;
      // 409: a munkamenet lejárt (pl. bezárt és újranyitott lap) → új hello.
      if (response.status === 409) {
        sessionAlive = false;
        void start();
        return;
      }
      if (!response.ok) return;
      const body = (await response.json().catch(() => null)) as { sequence?: number } | null;
      if (body?.sequence && body.sequence > sequence) sequence = body.sequence;
      else sequence += 1;
    };

    const start = async () => {
      if (disposed) return;
      const response = await post({ action: "hello", deviceId, tabId });
      if (!response?.ok || disposed) return;
      const body = (await response.json().catch(() => null)) as HelloResponse | null;
      if (!body) return;
      sequence = body.sequence;
      idleMs = body.idleMs || idleMs;
      heartbeatMs = body.heartbeatMs || heartbeatMs;
      sessionAlive = true;
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(() => void beat(), heartbeatMs);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") open();
      else close();
    };
    const onFocus = () => open();
    const onBlur = () => close();
    const onInteraction = () => {
      lastInteraction = Date.now();
      open();
    };
    const onPageHide = () => {
      const now = Date.now();
      close();
      const list = collect(now);
      if (!sessionAlive) return;
      beacon({
        action: "heartbeat",
        tabId,
        sequence: sequence + 1,
        visible: false,
        focused: false,
        interacted: false,
        segments: list.map((segment) => ({
          startAgeMs: Math.max(0, now - segment.start),
          endAgeMs: Math.max(0, now - segment.end),
        })),
      });
      beacon({ action: "logout" });
      sessionAlive = false;
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void start();
        open();
      }
    };

    open();
    void start();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    for (const event of ["pointerdown", "keydown", "scroll", "touchstart"] as const)
      window.addEventListener(event, onInteraction, { passive: true });

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      for (const event of ["pointerdown", "keydown", "scroll", "touchstart"] as const)
        window.removeEventListener(event, onInteraction);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [enabled]);
}
