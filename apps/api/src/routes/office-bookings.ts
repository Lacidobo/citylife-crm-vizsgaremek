import { createDb, tables } from "@crm/db";
import {
  calendarEvent,
  DomainError,
  type OfficeBooking,
  type OfficeResponse,
  officeCalendarDetails,
  officeDraft,
  officeGoogleCalendar,
  officeInPersonalCalendar,
  officeRecurringMeetings,
  officeTimes,
} from "@crm/domain";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { backgroundTask } from "../lib/background";
import { errorText } from "../lib/errors";
import { sendPush } from "../services/notifications";
import type { AppEnv, Viewer } from "../types";

export const officeBookings = new Hono<AppEnv>();
const noStore = { "Cache-Control": "private, no-store" };
interface Row {
  id: string;
  organizer_id: string;
  room: OfficeBooking["room"];
  kind: OfficeBooking["kind"];
  local_start: string;
  local_end: string;
  start_at: string;
  end_at: string;
  topic: string;
  subject: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  kitchen: number;
  kitchen_project: string;
  kitchen_apartment: string;
  participants_json: string;
  responses_json: string;
  proposals_json: string;
  state: OfficeBooking["state"];
  revision: number;
  created_at: string;
  updated_at: string;
}
function dto(row: Row, viewer: Viewer): OfficeBooking {
  const people = JSON.parse(row.participants_json) as { id: string; name: string }[];
  const responses = JSON.parse(row.responses_json) as Record<string, OfficeResponse>;
  const details = viewer.role === "admin" || people.some((p) => p.id === viewer.id);
  return {
    id: row.id,
    organizerId: row.organizer_id,
    room: row.room,
    kind: row.kind,
    localStart: row.local_start,
    localEnd: row.local_end,
    startAt: row.start_at,
    endAt: row.end_at,
    topic: row.topic,
    subject: row.subject ?? "",
    customerName: row.customer_name,
    customerPhone: details ? row.customer_phone : "",
    customerEmail: details ? row.customer_email : "",
    kitchen: Boolean(row.kitchen),
    kitchenProject: details ? (row.kitchen_project ?? "") : "",
    kitchenApartment: details ? (row.kitchen_apartment ?? "") : "",
    participants: people.map((p) => ({ ...p, response: responses[p.id] ?? "pending" })),
    proposals: details ? JSON.parse(row.proposals_json) : [],
    state: row.state,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function failure(error: unknown) {
  if (error instanceof DomainError)
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  const text = errorText(error);
  const conflict = text.includes("office_weekly_meeting")
    ? "Kedden 09:00–12:00 között a Kanapé a CityLife heti meetingé."
    : text.includes("office_room_conflict")
      ? "A helyszín erre az időszakra már foglalt."
      : text.includes("office_person_conflict")
        ? "Egy résztvevőnek már van átfedő irodafoglalása."
        : "";
  if (conflict) return Response.json({ error: conflict }, { status: 409, headers: noStore });
  console.error(JSON.stringify({ event: "office_booking_error", message: text }));
  return Response.json(
    { error: "A foglalás kezelése most nem sikerült." },
    { status: 503, headers: noStore },
  );
}
function range(from: string | undefined, to: string | undefined) {
  const start = Date.parse(from ?? ""),
    end = Date.parse(to ?? "");
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start > 63 * 86_400_000
  )
    throw new DomainError(400, "Érvényes, legfeljebb 63 napos időszak szükséges.");
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}
officeBookings.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const { from, to } = range(c.req.query("from"), c.req.query("to"));
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM crm_office_bookings WHERE start_at < ? AND end_at > ? ORDER BY start_at,id",
    )
      .bind(to, from)
      .all<Row>();
    let bookings = results.map((row) => dto(row, viewer));
    if (c.req.query("scope") === "mine")
      bookings = bookings.filter((b) => officeInPersonalCalendar(b, viewer.id));
    else bookings = [...bookings, ...officeRecurringMeetings(from, to)];
    const { results: team } = await c.env.DB.prepare(
      "SELECT id,name FROM crm_users WHERE active=1 ORDER BY name",
    ).all<{ id: string; name: string }>();
    return c.json({ bookings, team }, 200, noStore);
  } catch (error) {
    return failure(error);
  }
});

officeBookings.get("/:id/calendar", async (c) => {
  try {
    const row = await c.env.DB.prepare("SELECT * FROM crm_office_bookings WHERE id=?")
      .bind(c.req.param("id"))
      .first<Row>();
    if (!row) throw new DomainError(404, "A foglalás nem található.");
    const viewer = c.get("viewer"),
      booking = dto(row, viewer);
    if (booking.state !== "confirmed" || !officeInPersonalCalendar(booking, viewer.id))
      throw new DomainError(403, "Csak a résztvevő mentheti az elfogadott foglalást.");
    if (c.req.query("target") === "google")
      return c.json({ url: officeGoogleCalendar(booking) }, 200, noStore);
    const target = c.req.query("target");
    if (target !== "apple" && target !== "kitchen")
      throw new DomainError(400, "Ismeretlen naptár.");
    if (target === "kitchen" && !booking.kitchen)
      throw new DomainError(400, "Csak konyhás foglalás exportálható ebben a formátumban.");
    const details = officeCalendarDetails(booking);
    const disposition = c.req.query("open") === "1" ? "inline" : "attachment";
    return new Response(
      calendarEvent(
        {
          uid: `citylife-office-${booking.id}@crm.city-life.hu`,
          revision: booking.revision,
          title: details.title,
          description: details.description,
          location: details.location,
          start: details.start,
          duration: `PT${details.durationMinutes}M`,
          alarms: [],
          ...(target === "kitchen"
            ? {
                extraProperties: {
                  "X-CITYLIFE-BOOKING-ID": booking.id,
                  "X-CITYLIFE-CUSTOMER-NAME": booking.customerName,
                  "X-CITYLIFE-CUSTOMER-EMAIL": booking.customerEmail,
                  "X-CITYLIFE-CUSTOMER-PHONE": booking.customerPhone,
                  "X-CITYLIFE-PROJECT": booking.kitchenProject ?? "",
                  "X-CITYLIFE-APARTMENT": booking.kitchenApartment ?? "",
                },
              }
            : {}),
        },
        Date.now(),
      ),
      {
        headers: {
          ...noStore,
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": `${disposition}; filename="${target === "kitchen" ? "konyha" : "irodafoglalas"}-${booking.id}.ics"`,
        },
      },
    );
  } catch (error) {
    return failure(error);
  }
});

officeBookings.get("/:id", async (c) => {
  try {
    const row = await c.env.DB.prepare("SELECT * FROM crm_office_bookings WHERE id=?")
      .bind(c.req.param("id"))
      .first<Row>();
    if (!row) throw new DomainError(404, "A foglalás nem található.");
    return c.json({ booking: dto(row, c.get("viewer")) }, 200, noStore);
  } catch (error) {
    return failure(error);
  }
});

officeBookings.post("/", async (c) => {
  try {
    let input: Record<string, unknown>;
    try {
      const raw: unknown = await c.req.json();
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
      input = raw as Record<string, unknown>;
    } catch {
      throw new DomainError(400, "Hibás JSON-kérés.");
    }
    const viewer = c.get("viewer"),
      now = new Date().toISOString();
    const action = input.action;
    if (!["create", "update", "cancel", "accept", "decline", "propose"].includes(String(action)))
      throw new DomainError(400, "Ismeretlen foglalási művelet.");
    const old =
      action === "create"
        ? null
        : await c.env.DB.prepare("SELECT * FROM crm_office_bookings WHERE id=?")
            .bind(String(input.id ?? ""))
            .first<Row>();
    if (action !== "create" && !old) throw new DomainError(404, "A foglalás nem található.");
    if (old && (!Number.isInteger(input.revision) || input.revision !== old.revision))
      throw new DomainError(409, "A foglalás közben módosult. Frissítsd az adatokat.");
    const before = old ? dto(old, viewer) : null;
    const managing = !old || old.organizer_id === viewer.id || viewer.role === "admin";
    const id = old?.id ?? crypto.randomUUID();
    let result: D1Result;

    if (action === "create" || action === "update") {
      if (!managing)
        throw new DomainError(403, "Csak a szervező vagy admin szerkesztheti a foglalást.");
      if (old?.state === "cancelled")
        throw new DomainError(409, "A lemondott foglalás nem szerkeszthető.");
      const organizerId = old?.organizer_id ?? viewer.id;
      const draft = officeDraft(
        {
          ...input,
          subject: input.subject === undefined ? old?.subject : input.subject,
          kitchen: input.kitchen === undefined ? Boolean(old?.kitchen) : input.kitchen,
          kitchenProject:
            input.kitchenProject === undefined ? old?.kitchen_project : input.kitchenProject,
          kitchenApartment:
            input.kitchenApartment === undefined ? old?.kitchen_apartment : input.kitchenApartment,
        },
        organizerId,
      );
      const { results: active } = await c.env.DB.prepare(
        "SELECT id,name FROM crm_users WHERE active=1",
      ).all<{ id: string; name: string }>();
      const members = draft.participantIds.map((memberId) => {
        const member = active.find((p) => p.id === memberId);
        if (!member) throw new DomainError(400, "Csak aktív kolléga vehet részt a foglalásban.");
        return member;
      });
      const responses = Object.fromEntries(
        members.map((p) => [p.id, p.id === organizerId ? "accepted" : "pending"]),
      );
      const state = draft.kind === "own" ? "confirmed" : "pending";
      const values = [
        draft.room,
        draft.kind,
        draft.localStart,
        draft.localEnd,
        draft.startAt,
        draft.endAt,
        draft.topic,
        draft.subject,
        draft.customerName,
        draft.customerPhone,
        draft.customerEmail,
        draft.kitchen ? 1 : 0,
        draft.kitchenProject,
        draft.kitchenApartment,
        JSON.stringify(members),
        JSON.stringify(responses),
        state,
        now,
      ];
      result = old
        ? await c.env.DB.prepare(
            "UPDATE crm_office_bookings SET room=?,kind=?,local_start=?,local_end=?,start_at=?,end_at=?,topic=?,subject=?,customer_name=?,customer_phone=?,customer_email=?,kitchen=?,kitchen_project=?,kitchen_apartment=?,participants_json=?,responses_json=?,state=?,updated_at=?,proposals_json='[]',revision=revision+1,last_actor_id=?,last_action=? WHERE id=? AND revision=?",
          )
            .bind(...values, viewer.id, action, id, old.revision)
            .run()
        : await c.env.DB.prepare(
            "INSERT INTO crm_office_bookings(room,kind,local_start,local_end,start_at,end_at,topic,subject,customer_name,customer_phone,customer_email,kitchen,kitchen_project,kitchen_apartment,participants_json,responses_json,state,updated_at,id,organizer_id,created_at,last_actor_id,last_action) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          )
            .bind(...values, id, organizerId, now, viewer.id, action)
            .run();
    } else {
      if (!old || !before) throw new DomainError(404, "A foglalás nem található.");
      const member = before.participants.find((p) => p.id === viewer.id);
      if (action === "cancel") {
        if (!managing)
          throw new DomainError(403, "Csak a szervező vagy admin mondhatja le a foglalást.");
        if (old.state === "cancelled") throw new DomainError(409, "A foglalás már le lett mondva.");
        result = await c.env.DB.prepare(
          "UPDATE crm_office_bookings SET state='cancelled',revision=revision+1,updated_at=?,last_actor_id=?,last_action=? WHERE id=? AND revision=?",
        )
          .bind(now, viewer.id, action, id, old.revision)
          .run();
      } else {
        if (!member || old.organizer_id === viewer.id || old.kind !== "shared")
          throw new DomainError(403, "Ehhez meghívott résztvevőnek kell lenned.");
        if (!["pending", "confirmed"].includes(old.state) || Date.parse(old.start_at) <= Date.now())
          throw new DomainError(409, "Erre a foglalásra már nem lehet válaszolni.");
        if (action === "propose") {
          const proposal = officeTimes(input);
          const proposals = before.proposals.filter((p) => p.userId !== viewer.id);
          proposals.push({
            userId: viewer.id,
            name: viewer.name,
            room: proposal.room,
            localStart: proposal.localStart,
            localEnd: proposal.localEnd,
          });
          result = await c.env.DB.prepare(
            "UPDATE crm_office_bookings SET proposals_json=?,revision=revision+1,updated_at=?,last_actor_id=?,last_action=? WHERE id=? AND revision=?",
          )
            .bind(JSON.stringify(proposals), now, viewer.id, action, id, old.revision)
            .run();
        } else {
          const responses = JSON.parse(old.responses_json) as Record<string, OfficeResponse>;
          const response = action === "accept" ? "accepted" : "declined";
          if (responses[viewer.id] === response)
            throw new DomainError(409, "Ezt a választ már rögzítetted.");
          responses[viewer.id] = response;
          const state =
            response === "declined"
              ? "declined"
              : Object.values(responses).every((r) => r === "accepted")
                ? "confirmed"
                : "pending";
          result = await c.env.DB.prepare(
            "UPDATE crm_office_bookings SET responses_json=?,state=?,revision=revision+1,updated_at=?,last_actor_id=?,last_action=? WHERE id=? AND revision=?",
          )
            .bind(JSON.stringify(responses), state, now, viewer.id, action, id, old.revision)
            .run();
        }
      }
    }
    if (!result.meta.changes)
      throw new DomainError(409, "A foglalás közben módosult. Frissítsd az adatokat.");
    const saved = await c.env.DB.prepare("SELECT * FROM crm_office_bookings WHERE id=?")
      .bind(id)
      .first<Row>();
    if (!saved) throw new DomainError(503, "A mentett foglalás nem olvasható vissza.");
    const booking = dto(saved, viewer);
    // The notification rows commit atomically with the booking via the D1 triggers.
    // A push failure cannot roll back a booking or lose its in-app notification.
    const push = (async () => {
      const db = createDb(c.env.DB);
      const n = tables.crmNotifications;
      const rows = await db
        .select()
        .from(n)
        .where(
          and(
            eq(n.sourceId, id),
            eq(n.sourceVersion, String(booking.revision)),
            eq(n.kind, "office_booking"),
          ),
        );
      await Promise.all(rows.map((row) => sendPush(c.env, db, row)));
    })().catch(() =>
      console.error(JSON.stringify({ event: "office_notification_push_failed", bookingId: id })),
    );
    const waitUntil = backgroundTask(c);
    if (waitUntil) waitUntil(push);
    else await push;
    return c.json({ booking }, 200, noStore);
  } catch (error) {
    return failure(error);
  }
});
