// Háttérfeladat a válasz után (Workers `waitUntil`). Teszt- vagy más környezetben, ahol nincs
// ExecutionContext, `undefined`: ilyenkor a hívó megvárja a feladatot.

type WithExecutionCtx = { executionCtx: { waitUntil(promise: Promise<unknown>): void } };

export function backgroundTask(
  c: WithExecutionCtx,
): ((promise: Promise<unknown>) => void) | undefined {
  try {
    const ctx = c.executionCtx;
    return (promise) => ctx.waitUntil(promise);
  } catch {
    return undefined;
  }
}
