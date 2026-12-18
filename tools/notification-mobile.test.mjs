// Optional real-browser regression: npm install --prefix /tmp/citylife-browser playwright@1.56.1
// PLAYWRIGHT_MODULE=/tmp/citylife-browser/node_modules/playwright/index.mjs node tools/notification-mobile.test.mjs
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
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch("http://127.0.0.1:5173/")).ok;
    } catch {
      /* server starting */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(ready, "Vite must start");
  await mkdir("notification-browser-artifacts", { recursive: true });
  for (const [name, engine] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    const browser = await engine.launch();
    try {
      for (const viewport of [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
        { width: 667, height: 375 },
        { width: 1280, height: 800 },
        { width: 1512, height: 982 },
      ]) {
        const page = await browser.newPage({
          viewport,
          isMobile: viewport.width < 500,
          hasTouch: true,
        });
        const reference = viewport.width === 1512;
        const items = Array.from({ length: reference ? 3 : 40 }, (_, index) => ({
          id: index + 1,
          userId: "anna",
          title: `Meghívó ${index + 1}`,
          kind: "office_booking",
          body: "Egyeztetés · Kanapé · Kovács Anna",
          url: `/irodafoglalas?booking=${index + 1}`,
          readAt: "",
          resolvedAt: "",
          sourceType: "office_invite",
          requiresResponse: true,
          createdAt: "2026-11-13T09:00:00Z",
          eventAt: "2030-01-07T08:00:00Z",
        }));
        if (reference) {
          Object.assign(items[0], {
            eventAt: "2026-11-13T08:00:00Z",
            eventDetails: {
              endAt: "2026-11-13T09:00:00Z",
              location: "Iroda – Tárgyaló",
              topic: "Közös meeting",
              participantNames: ["Anna", "Béla", "Csaba", "Dóra"],
            },
          });
          Object.assign(items[1], {
            kind: "task_due",
            sourceType: "followup",
            requiresResponse: false,
            eventAt: "2026-11-13T13:00:00Z",
            title: "Esedékes utánkövetés",
            body: "Ügyfél visszahívása – Derék utca",
          });
          Object.assign(items[2], {
            kind: "calendar_event",
            sourceType: "office_today",
            requiresResponse: false,
            eventAt: "2026-11-13T14:30:00Z",
            eventDetails: {
              endAt: "2026-11-13T15:30:00Z",
              location: "Tárgyaló",
              topic: "Foglalás megerősítés",
              participantNames: ["Anna"],
            },
          });
        }
        const summary = [
          { category: "invitations", count: 103 },
          { category: "tasks", count: 7 },
          { category: "overdue", count: 5 },
          { category: "viewings", count: 2 },
          ...(!reference
            ? [
                { category: "office", count: 4 },
                { category: "other", count: 3 },
              ]
            : []),
        ];
        const total = summary.reduce((sum, group) => sum + group.count, 0);
        let snoozed = false;
        await page.route("http://127.0.0.1:5173/api/**", async (route) => {
          const url = new URL(route.request().url());
          let payload;
          if (url.pathname === "/api/crm")
            payload = {
              mode: "live",
              viewer: {
                id: "anna",
                name: "Kovács Anna",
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
          else if (url.pathname === "/api/notifications") {
            if (route.request().method() === "POST") {
              const body = route.request().postDataJSON();
              if (body.action === "snooze") snoozed = true;
              if (body.action === "mark_seen")
                for (const item of items)
                  if (body.ids.includes(item.id)) item.readAt = "2026-11-13T09:00:00Z";
              payload = { success: true };
            } else
              payload = {
                userId: "anna",
                serverNow: "2026-11-13T09:00:00Z",
                snoozedUntil: snoozed ? "2026-11-13T09:30:00Z" : "",
                popupEligible: !snoozed,
                attentionCount: total,
                summary,
                unreadCount: 0,
                pending: items,
                notifications: items,
                hasMore: false,
                nextCursor: null,
                pushEndpoints: [],
                publicKey: "",
              };
          } else
            payload = {
              enabled: false,
              projects: [],
              bookings: [],
              viewings: [],
              team: [],
              pending: [],
              success: true,
            };
          await route.fulfill({ json: payload });
        });
        await page.goto("http://127.0.0.1:5173/ertesitesek");
        const dialog = page.getByRole("dialog", { name: "Új értesítéseid vannak!" });
        await dialog.waitFor();
        // Simulated standalone iPhone safe areas, plus a reduced visual viewport / keyboard.
        if (viewport.width === 390) {
          await dialog.evaluate((el) => {
            el.style.setProperty("--notification-safe-top", "59px");
            el.style.setProperty("--notification-safe-bottom", "34px");
          });
        }
        const box = await dialog.boundingBox();
        assert(box.width <= 560 && box.height <= 720, "Desktop size must be capped");
        if (viewport.width === 390) {
          assert(
            box.y >= 71 && box.y + box.height <= viewport.height - 46,
            "Safe areas must stay clear",
          );
        }
        assert.equal(
          await dialog.locator(".notification-popup-item").count(),
          summary.length,
          "Render categories, never individual rows",
        );
        assert(
          box &&
            box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= viewport.width + 1 &&
            box.y + box.height <= viewport.height + 1,
          "Modal must fit the viewport",
        );
        const body = dialog.locator(".dialog-body");
        if (viewport.height < 600)
          assert(
            await body.evaluate((el) => el.scrollHeight > el.clientHeight),
            "Long lists must scroll inside the modal",
          );
        await body.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        if (viewport.height < 600)
          assert(await body.evaluate((el) => el.scrollTop > 0), "The last rows must be reachable");
        const footer = await dialog.locator(".dialog-foot").boundingBox();
        assert(
          footer && footer.y + footer.height <= viewport.height + 1,
          "Actions must remain on screen",
        );
        await page.locator(".search input").evaluate((el) => el.focus());
        assert(
          await page.evaluate(() => document.activeElement?.closest("dialog") !== null),
          "Native modal must keep background controls inert",
        );
        await page.keyboard.press("Tab");
        assert(
          await page.evaluate(() => document.activeElement?.closest("dialog") !== null),
          "Keyboard focus must remain in the modal",
        );
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        if (viewport.width === 390) {
          await page.evaluate(() => {
            document.documentElement.style.setProperty("--notification-viewport", "400px");
            document.documentElement.style.setProperty("--notification-viewport-top", "40px");
          });
          const reduced = await dialog.boundingBox();
          const reducedFooter = await dialog.locator(".dialog-foot").boundingBox();
          assert(
            reduced.y >= 111 && reducedFooter.y + reducedFooter.height <= 394,
            "Keyboard viewport keeps X and buttons safe",
          );
          await page.evaluate(() => window.dispatchEvent(new Event("resize")));
        }
        await page.screenshot({
          path: `notification-browser-artifacts/${name}-${viewport.width}.png`,
        });
        if (reference && name === "webkit") {
          await dialog.screenshot({
            path: "notification-browser-artifacts/approved-popup.jpg",
            type: "jpeg",
            quality: 55,
          });
        }
        await dialog.getByRole("button", { name: "Bezárás", exact: true }).click();
        assert.equal(await page.getByRole("dialog").count(), 0, "X dismisses without resolving");
        await page.getByRole("button", { name: `${total} figyelmet igénylő értesítés` }).click();
        const popover = page.getByRole("dialog", { name: "Értesítések", exact: true });
        const panel = await popover.boundingBox();
        assert(
          panel.x >= 0 && panel.x + panel.width <= viewport.width + 1,
          "Bell panel must not overflow either edge",
        );
        assert(panel.y + panel.height <= viewport.height + 1, "Bell footer must stay visible");
        await popover.getByRole("button", { name: "Mind olvasott" }).waitFor();
        await page.getByRole("link", { name: "Összes értesítés" }).click();
        assert.equal(
          await page.getByRole("dialog").count(),
          0,
          "Internal navigation must not reopen the popup",
        );
        await page.close();
        console.log(
          `PASS ${name} ${viewport.width}x${viewport.height}: fit, scroll, footer, inert background, focus, dismissal, navigation`,
        );
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill("SIGTERM");
}
