// Az admin felületről mentett rendszerbeállítások érvényesítése: a kérés környezetében a tárolt értékek
// felülírják a wrangler `vars` értékeit, így minden útvonal és szolgáltatás a dinamikus beállítást látja.
import type { MiddlewareHandler } from "hono";
import { effectiveEnv } from "../services/app-settings";
import type { AppEnv } from "../types";

export const settingsOverlay: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("baseEnv", c.env);
  c.env = await effectiveEnv(c.env);
  await next();
};
