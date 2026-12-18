import type { MiddlewareHandler } from "hono";

/** Minden kéréshez azonosítót rendel, és visszaadja az `X-Request-Id` fejlécben. */
export const requestId: MiddlewareHandler<{ Variables: { requestId: string } }> = async (
  c,
  next,
) => {
  const id = c.req.header("cf-ray") ?? crypto.randomUUID();
  c.set("requestId", id);
  await next();
  c.header("X-Request-Id", id);
};
