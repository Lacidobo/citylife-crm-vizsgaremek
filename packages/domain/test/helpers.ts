import { expect } from "vitest";

type Fn = (...args: any[]) => unknown;

/** Eredmény vagy hiba (státusz + üzenet) rögzítése, hogy a két implementáció összevethető legyen. */
export function outcome(fn: () => unknown) {
  try {
    return { ok: fn() };
  } catch (e) {
    const err = e as { status?: number; message: string };
    return { error: { status: err.status, message: err.message } };
  }
}

/** Azonos bemenetre a régi és az új függvény azonos eredményt (vagy hibát) adjon. */
export function sameOutcome(legacy: Fn, current: Fn, ...args: unknown[]) {
  const a = outcome(() => legacy(...args));
  const b = outcome(() => current(...args));
  expect(b).toEqual(a);
  return b;
}
