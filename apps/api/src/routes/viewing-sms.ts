// Megtekintés-SMS, ügyfél-naptár (ICS), naptársablonok és névnapok végpontjai.
import { createDb } from "@crm/db";
import {
  customerCalendar,
  customerCalendarDefault,
  customerEventDetails,
  DomainError,
  googleCalendarUrl,
  requireFeature,
  type ViewingRow,
  viewingCalendar,
} from "@crm/domain";
import { Hono } from "hono";
import {
  calendarOptions,
  calendarSettings,
  calendarTemplateAction,
  rememberCalendar,
} from "../services/calendar-settings";
import { saveCustomerCalendarEvent } from "../services/customer-calendar";
import { loadSnapshot } from "../services/leads";
import { listNamedays, namedayAction } from "../services/namedays";
import { listViewingRange, listViewings, viewingAction } from "../services/viewing-sms";
import type { AppEnv } from "../types";

const MAX_BODY_CHARS = 12_000;
const noStore = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });

/** A DomainError saját állapotkódjával, minden más hiba 503-mal ("átmenetileg nem elérhető"). */
function failure(error: unknown) {
  if (error instanceof DomainError) return json({ error: error.message }, error.status);
  console.error("viewing_sms_failed", error instanceof Error ? error.name : "Error");
  return json({ error: "A megtekintési funkció átmenetileg nem elérhető." }, 503);
}

/** A kérés törzse szövegként, a méret folyamatos ellenőrzésével. */
async function limitedText(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let raw = "";
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_CHARS) {
        await reader.cancel();
        throw new DomainError(413, "Túl hosszú kérés.");
      }
      raw += decoder.decode(value, { stream: true });
    }
    return raw + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await limitedText(request));
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError(400, "Hibás kérés.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new DomainError(400, "Hibás kérés.");
  return parsed as Record<string, unknown>;
}

const requireContentType = (request: Request, type: string) => {
  if (!request.headers.get("Content-Type")?.startsWith(type))
    throw new DomainError(403, "Eltérő eredetű művelet nem engedélyezett.");
};

export const viewingSms = new Hono<AppEnv>();

viewingSms.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const params = new URL(c.req.url).searchParams;
    requireFeature(viewer, c.env);
    if (params.get("capabilities") === "1") return json({ enabled: true });
    const db = createDb(c.env.DB);
    const data = await loadSnapshot(db, viewer);
    if (params.has("from"))
      return json(await listViewingRange(c.env, data, params.get("from"), params.get("to")));
    const result = await listViewings(c.env, data, Number(params.get("leadId")));
    if (params.get("format") === "ics") {
      const viewing = result.viewings.find((v) => v.id === Number(params.get("viewingId")));
      if (!viewing) throw new DomainError(404, "A megtekintés nem található vagy nem elérhető.");
      if (viewing.status !== "pending" || result.lead.status === "closed")
        throw new DomainError(409, "Csak egyeztetett megtekintés tehető a naptárba.");
      return new Response(viewingCalendar(viewing as ViewingRow), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          // inline=1: az Apple-eszközök a „Hozzáadás a Naptárhoz” lapot nyitják letöltés helyett.
          "Content-Disposition": `${params.get("inline") === "1" ? "inline" : "attachment"}; filename="citylife-megtekintes-${viewing.id}.ics"`,
          "X-Content-Type-Options": "nosniff",
          ...noStore,
        },
      });
    }
    return json(result);
  } catch (error) {
    return failure(error);
  }
});

viewingSms.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    requireContentType(c.req.raw, "application/json");
    requireFeature(viewer, c.env);
    const payload = await jsonBody(c.req.raw);
    const data = await loadSnapshot(createDb(c.env.DB), viewer);
    return json(await viewingAction(c.env, data, payload));
  } catch (error) {
    return failure(error);
  }
});

export const calendarTemplates = new Hono<AppEnv>();
calendarTemplates.get("/", async (c) => {
  try {
    return json(await calendarSettings(c.env, c.get("viewer").id));
  } catch (error) {
    return failure(error);
  }
});
calendarTemplates.post("/", async (c) => {
  try {
    requireContentType(c.req.raw, "application/json");
    return json(await calendarTemplateAction(c.env, c.get("viewer").id, await jsonBody(c.req.raw)));
  } catch (error) {
    return failure(error);
  }
});

export const namedaysRoute = new Hono<AppEnv>();
namedaysRoute.get("/", async (c) => {
  try {
    const params = new URL(c.req.url).searchParams;
    const result = await listNamedays(
      c.env,
      c.get("viewer"),
      Date.now(),
      params.get("settings") === "1",
    );
    return json(
      params.get("summary") === "1" ? { day: result.day, pending: result.pending } : result,
    );
  } catch (error) {
    return failure(error);
  }
});
namedaysRoute.post("/", async (c) => {
  try {
    requireContentType(c.req.raw, "application/json");
    return json(await namedayAction(c.env, c.get("viewer"), await jsonBody(c.req.raw)));
  } catch (error) {
    return failure(error);
  }
});

export const customerCalendarRoute = new Hono<AppEnv>();

async function calendarContext(
  c: { env: AppEnv["Bindings"]; get: (k: "viewer") => AppEnv["Variables"]["viewer"] },
  leadIdRaw: unknown,
) {
  const viewer = c.get("viewer");
  if (!leadIdRaw) return { viewer, lead: null };
  const id = Number(leadIdRaw);
  const data = await loadSnapshot(createDb(c.env.DB), viewer);
  const lead = Number.isSafeInteger(id) && id > 0 ? data.leads.find((l) => l.id === id) : undefined;
  if (!lead) throw new DomainError(404, "Az ügyfél nem található vagy nem elérhető.");
  return { viewer, lead };
}

customerCalendarRoute.get("/", async (c) => {
  try {
    const params = new URL(c.req.url).searchParams;
    if (params.get("capabilities") === "1") return json({ enabled: true });
    const { viewer, lead } = await calendarContext(c, params.get("leadId"));
    return json({
      lead: lead ? { id: lead.id, name: lead.name } : null,
      localStart: customerCalendarDefault(),
      ...(await calendarSettings(c.env, viewer.id)),
    });
  } catch (error) {
    return failure(error);
  }
});

/** Az űrlap mezőiből az ellenőrzött beállítások (időtartam, jelzések) és az ügyfél. */
async function customerInput(
  c: { env: AppEnv["Bindings"]; get: (k: "viewer") => AppEnv["Variables"]["viewer"] },
  input: Record<string, string>,
) {
  const { viewer, lead } = await calendarContext(c, input.leadId);
  let reminders: unknown;
  try {
    reminders = input.reminders ? JSON.parse(input.reminders) : [60, 30];
  } catch {
    throw new DomainError(400, "Hibás emlékeztető.");
  }
  const options = calendarOptions({ ...input, reminders });
  const event = { ...input, ...options, localStart: String(input.localStart ?? "") };
  return { viewer, lead, options, event };
}

const EVENT_FIELDS = ["title", "eventId", "localStart", "leadId", "durationMinutes", "reminders"];

customerCalendarRoute.post("/", async (c) => {
  try {
    requireContentType(c.req.raw, "application/x-www-form-urlencoded");
    const input = Object.fromEntries(new URLSearchParams(await limitedText(c.req.raw)));
    if (input.capabilities === "1") return json({ enabled: true });
    const { viewer, lead, options, event } = await customerInput(c, input);
    const details = customerEventDetails(lead, event);
    const appointmentId = await saveCustomerCalendarEvent(
      c.env.DB,
      viewer,
      lead,
      input.eventId ?? "",
      details,
    );
    if (input.target === "crm") {
      await rememberCalendar(c.env, viewer.id, { ...input, ...options });
      return json({ appointmentId, saved: true });
    }
    // A külső naptárba lépés előtt a CRM-ben is rögzül ugyanaz az esemény.
    if (input.target === "google" || input.target === "apple") {
      await rememberCalendar(c.env, viewer.id, { ...input, ...options });
      if (input.target === "google") return json({ url: googleCalendarUrl(details) });
      const query = new URLSearchParams();
      for (const key of EVENT_FIELDS) if (input[key]) query.set(key, input[key]);
      return json({ url: `/api/customer-calendar/event.ics?${query}` });
    }
    const body = customerCalendar(lead, event);
    await rememberCalendar(c.env, viewer.id, { ...input, ...options });
    return new Response(body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="citylife-esemeny.ics"',
        "X-Content-Type-Options": "nosniff",
        ...noStore,
      },
    });
  } catch (error) {
    return failure(error);
  }
});

/** Az Apple Naptár megnyitásához: ugyanaz az esemény inline ICS-ként (iOS/macOS a hozzáadás-lapot mutatja). */
customerCalendarRoute.get("/event.ics", async (c) => {
  try {
    const params = new URL(c.req.url).searchParams;
    const input: Record<string, string> = {};
    for (const key of EVENT_FIELDS) {
      const value = params.get(key);
      if (value) input[key] = value;
    }
    const { lead, event } = await customerInput(c, input);
    return new Response(customerCalendar(lead, event), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="citylife-esemeny.ics"',
        "X-Content-Type-Options": "nosniff",
        ...noStore,
      },
    });
  } catch (error) {
    return failure(error);
  }
});
