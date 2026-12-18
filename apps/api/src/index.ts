import { createDb } from "@crm/db";
import { Hono } from "hono";
import { cachedKeyReader, verifiedAccessEmail } from "./lib/access";
import { loginRedirectHtml } from "./login/page";
import { auditObserver } from "./middleware/audit-observer";
import {
  authenticate,
  cookieValue,
  LOCAL_HOSTS,
  SYNTHETIC_COOKIE,
  sameOriginWrites,
} from "./middleware/auth";
import { buyerGuard } from "./middleware/buyer-guard";
import { requestId } from "./middleware/request-id";
import { settingsOverlay } from "./middleware/settings";
import { admin } from "./routes/admin";
import { adminUsers } from "./routes/admin-users";
import { audit } from "./routes/audit";
import { businessSearch } from "./routes/business-search";
import { commitmentDocuments } from "./routes/commitment-documents";
import { crm } from "./routes/crm";
import { customerScreenshot } from "./routes/customer-screenshot";
import { customerSharing } from "./routes/customer-sharing";
import { customers } from "./routes/customers";
import { freshMeat } from "./routes/fresh-meat";
import { login } from "./routes/login";
import { notifications } from "./routes/notifications";
import { officeBookings } from "./routes/office-bookings";
import { orient } from "./routes/orient";
import { partners } from "./routes/partners";
import { phantomProperties } from "./routes/phantom-properties";
import { profile } from "./routes/profile";
import { projects } from "./routes/projects";
import { propertyOffers } from "./routes/property-offers";
import {
  calendarTemplates,
  customerCalendarRoute,
  namedaysRoute,
  viewingSms,
} from "./routes/viewing-sms";
import { viewingStatements } from "./routes/viewing-statements";
import { work } from "./routes/work";
import { runScheduled } from "./scheduled";
import { findActiveUserById } from "./services/users";
import type { AppEnv, Bindings } from "./types";

export const app = new Hono<AppEnv>();

app.use("*", requestId);

// Nyilvános, adatot nem tartalmazó állapot-végpont (Access nélkül is elérhető).
app.get("/healthz", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ ok: true, db: "up" });
  } catch {
    return c.json({ ok: false, db: "down" }, 503);
  }
});

// A főoldal az Access-ben nyilvános: érvényes Access-belépés nélkül a saját belépő oldalra irányít,
// egyébként a CRM felületét adja. (A felület adatot csak a védett /api/* hívásokon kap.)
app.on(["GET", "HEAD"], "/", async (c) => {
  if (c.env.CRM_AUTH_MODE !== "synthetic") {
    const email = await verifiedAccessEmail(
      c.req.header("Cf-Access-Jwt-Assertion") ??
        cookieValue(c.req.header("Cookie"), "CF_Authorization"),
      { teamDomain: c.env.ACCESS_TEAM_DOMAIN ?? "", audience: c.env.ACCESS_AUDIENCE ?? "" },
      cachedKeyReader(),
    );
    // Üres 302-t a mobil böngésző gyakran nem követi: fehér lap a domainen, /auth/login kézzel már jó.
    if (!email) {
      const headers = {
        "Cache-Control": "private, no-store",
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      };
      return c.req.method === "HEAD"
        ? c.body(null, 200, headers)
        : c.body(loginRedirectHtml(), 200, headers);
    }
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

// Helyi fejlesztői belépés: csak szintetikus módban és localhoston él, máshol 404.
// Példa: http://localhost:8787/auth/dev-login?user=szilagyi-laszlo
app.get("/auth/dev-login", async (c) => {
  const url = new URL(c.req.url);
  if (c.env.CRM_AUTH_MODE !== "synthetic" || !LOCAL_HOSTS.has(url.hostname)) {
    return c.json({ error: "Nem található." }, 404);
  }
  const id = url.searchParams.get("user") ?? "";
  const user = id ? await findActiveUserById(createDb(c.env.DB), id) : null;
  if (!user) return c.json({ error: "Ismeretlen vagy inaktív tesztfelhasználó." }, 404);
  c.header(
    "Set-Cookie",
    `${SYNTHETIC_COOKIE}=${encodeURIComponent(user.id)}; Path=/; HttpOnly; SameSite=Lax`,
  );
  return c.redirect("/", 302);
});

// Belépő oldal (nyilvános, adat nélkül) és az Access utáni visszatérés.
app.route("/auth", login);

// Minden /api/* hívás hitelesített, és a módosítók azonos eredetűek.
app.use("/api/*", settingsOverlay, sameOriginWrites, authenticate, buyerGuard, auditObserver);
app.route("/api/crm-audit", audit);
app.route("/api/crm", crm);
app.route("/api/partners", partners);
app.route("/api/work", work);
app.route("/api/fresh-meat", freshMeat);
app.route("/api/business-advertiser-search", businessSearch);
app.route("/api/customers", customers);
app.route("/api/customer-sharing", customerSharing);
app.route("/api/customer-screenshot", customerScreenshot);
app.route("/api/notifications", notifications);
app.route("/api/profile", profile);
app.route("/api/admin/users", adminUsers);
app.route("/api/admin", admin);
app.route("/api/phantom-properties", phantomProperties);
app.route("/api/orient-available-units", orient);
app.route("/api/projects", projects);
app.route("/api/viewing-statements", viewingStatements);
app.route("/api/commitment-documents", commitmentDocuments);
app.route("/api/viewing-sms", viewingSms);
app.route("/api/property-offers", propertyOffers);
app.route("/api/office-bookings", officeBookings);
app.route("/api/customer-calendar", customerCalendarRoute);
app.route("/api/calendar-templates", calendarTemplates);
app.route("/api/namedays", namedaysRoute);

app.notFound((c) => c.json({ error: "Nem található." }, 404));
app.onError((err, c) => {
  console.error(
    JSON.stringify({ level: "error", requestId: c.get("requestId"), message: err.message }),
  );
  return c.json({ error: "Váratlan hiba történt." }, 500);
});

export default {
  fetch: app.fetch,
  scheduled: (controller: ScheduledController, env: Bindings, ctx: ExecutionContext) =>
    runScheduled(controller, env, ctx),
};
