// /auth/login: nyilvános belépő oldal (az Access-alkalmazásban külön kivétellel érhető el bejelentkezés
// nélkül). /auth/enter: az Access mögött van; a Google-belépés után ide tér vissza, és a CRM-re irányít.
import { Hono } from "hono";
import { loginPage } from "../login/page";
import type { AppEnv } from "../types";

export const login = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store", Vary: "Cookie" };

const pageHeaders = {
  ...noStore,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

login.on(["GET", "HEAD"], "/login", (c) =>
  c.req.method === "HEAD" ? c.body(null, 200, pageHeaders) : c.body(loginPage(), 200, pageHeaders),
);

login.on(["GET", "HEAD"], "/enter", (c) => c.redirect("/", 302));

login.all("*", (c) => c.body(null, 405, { ...noStore, Allow: "GET, HEAD" }));
