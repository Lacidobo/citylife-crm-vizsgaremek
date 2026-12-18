import { useRef } from "react";

/**
 * Nem mentett módosítás jelzése: az első renderelt érték az alap, a mostani érték JSON-ja ettől eltér-e.
 * `reset()` az aktuális értéket teszi új alappá (például piszkozat-mentés után).
 */
export function useDirty(value: unknown): { dirty: boolean; reset: () => void } {
  const current = JSON.stringify(value);
  const baseline = useRef(current);
  return {
    dirty: current !== baseline.current,
    reset: () => {
      baseline.current = current;
    },
  };
}
