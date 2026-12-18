// Optional browser regression, using the same isolated Playwright setup as notification-mobile.test.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const { chromium, webkit } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright"
);
const server = spawn(
  "pnpm",
  ["--filter", "@crm/web", "exec", "vite", "--host", "127.0.0.1", "--port", "5173"],
  { stdio: "ignore" },
);
const booking = {
  id: "evening",
  organizerId: "anna",
  room: "sofa",
  kind: "shared",
  localStart: "2026-11-21T18:00",
  localEnd: "2026-11-21T21:00",
  startAt: "2026-11-21T17:00:00Z",
  endAt: "2026-11-21T20:00:00Z",
  topic: "Szombat esti meeting",
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  participants: [{ id: "anna", name: "Teszt Anna", response: "accepted" }],
  proposals: [],
  state: "confirmed",
  revision: 1,
  createdAt: "",
  updatedAt: "",
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch("http://127.0.0.1:5173/")).ok;
    } catch {
      /* starting */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(ready, "Vite must start");
  await mkdir("office-browser-artifacts", { recursive: true });
  for (const [name, engine] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    const browser = await engine.launch();
    try {
      for (const viewport of [
        { width: 440, height: 956 },
        { width: 1280, height: 800 },
      ]) {
        const page = await browser.newPage({
          viewport,
          isMobile: viewport.width < 500,
          hasTouch: true,
        });
        await page.route("http://127.0.0.1:5173/api/**", async (route) => {
          const path = new URL(route.request().url()).pathname;
          let payload = {
            enabled: false,
            projects: [],
            bookings: [],
            viewings: [],
            team: [],
            pending: [],
          };
          if (path === "/api/crm")
            payload = {
              mode: "live",
              viewer: {
                id: "anna",
                name: "Teszt Anna",
                email: "anna@example.test",
                role: "sales",
                canViewAll: false,
                canReassign: false,
                officialPhone: "",
                avatarUrl: "",
              },
              team: [],
              leads: [],
              notes: [],
              matches: [],
              assignments: [],
            };
          if (path === "/api/notifications")
            payload = {
              userId: "anna",
              serverNow: "2026-11-14T06:00:00Z",
              summary: [],
              pending: [],
              notifications: [],
              attentionCount: 0,
              unreadCount: 0,
              popupEligible: false,
              snoozedUntil: "",
              pushEndpoints: [],
            };
          if (path === "/api/office-bookings") payload = { bookings: [booking], team: [] };
          if (path === "/api/office-bookings/evening") payload = { booking };
          await route.fulfill({ json: payload });
        });
        await page.goto("http://127.0.0.1:5173/irodafoglalas?view=week&date=2026-11-16");
        const calendar = page.getByRole("region", { name: "Naptár", exact: true });
        await calendar.getByTitle("Hétvégi foglalások száma").waitFor();
        assert.equal(await calendar.locator(".cal-event").count(), 0);
        await calendar.getByRole("checkbox", { name: /Hétvége is/ }).check();
        const event = calendar.locator(".cal-event").filter({ hasText: "Szombat esti meeting" });
        await event.waitFor();
        assert((await event.textContent()).includes("18:00–21:00"));
        const geometry = await event.evaluate((el) => ({
          top: parseFloat(el.style.top),
          height: el.getBoundingClientRect().height,
          bottom: el.offsetTop + el.offsetHeight,
          grid: el.closest(".cal-body").clientHeight,
        }));
        assert.equal(geometry.top, 480);
        assert(
          geometry.height >= 140 && geometry.bottom <= geometry.grid,
          "Full evening meeting must fit in the expanded grid",
        );
        await calendar.locator(".cal-scroll").evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await event.scrollIntoViewIfNeeded();
        const box = await event.boundingBox();
        assert(
          box.x >= 0 && box.x + box.width <= viewport.width + 1,
          "Weekend booking fits horizontally",
        );
        await page.screenshot({ path: `office-browser-artifacts/${name}-${viewport.width}.png` });
        await event.click();
        await page.getByRole("dialog", { name: "Irodafoglalás", exact: true }).waitFor();
        await page.getByRole("button", { name: "Bezárás", exact: true }).click();
        await calendar.getByRole("checkbox", { name: /Hétvége is/ }).uncheck();
        assert.equal(await calendar.locator(".cal-event").count(), 0);
        console.log(
          `PASS ${name} ${viewport.width}x${viewport.height}: Saturday 18–21 visible, full duration, scroll, details, weekend toggle`,
        );
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill("SIGTERM");
}
