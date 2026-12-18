// /api/customers: ügyfél létrehozása külső (ChatGPT-ügynök) hívásból. Szigorúbb, mint az /api/crm create_lead:
// érvényes telefonszám kötelező, a duplikáció sosem írható felül.
import { createDb, tables } from "@crm/db";
import { dedupePhone, fold, followUpOrDefault, isValidEmail, trimLower } from "@crm/domain";
import { Hono } from "hono";
import { duplicateFor, findDuplicateCustomer } from "../services/customers";
import { listTeam } from "../services/users";
import type { AppEnv, Viewer } from "../types";

export const customers = new Hono<AppEnv>();

class Failure extends Error {
  constructor(
    readonly failure: { error: string; code: string } & Record<string, unknown>,
    readonly status: number,
  ) {
    super(failure.error);
  }
}

const clean = (value: unknown) => String(value ?? "").trim();
const validPhone = (value: string) => /^\+?[0-9]{7,15}$/.test(dedupePhone(value));

async function createCustomer(
  db: ReturnType<typeof createDb>,
  viewer: Viewer,
  input: Record<string, string>,
  source: string,
) {
  const name = clean(input.name);
  const phone = dedupePhone(clean(input.phone));
  const email = trimLower(clean(input.email));
  const note = clean(input.note);
  if (!name || name.length > 160)
    throw new Failure(
      {
        error: "A név megadása kötelező, és legfeljebb 160 karakter lehet.",
        code: "invalid_input",
      },
      400,
    );
  if (!phone || !validPhone(phone))
    throw new Failure(
      { error: "Adj meg érvényes telefonszámot (például: +36301234567).", code: "invalid_input" },
      400,
    );
  if (email && !isValidEmail(email))
    throw new Failure({ error: "Az e-mail-cím formátuma hibás.", code: "invalid_input" }, 400);
  if (note.length > 4000)
    throw new Failure(
      { error: "A megjegyzés legfeljebb 4000 karakter lehet.", code: "invalid_input" },
      400,
    );
  const { strong } = await findDuplicateCustomer(db, { name, phone, email });
  if (strong) {
    throw new Failure(
      {
        error: "Ez az ügyfél már szerepel a CRM-ben.",
        code: "duplicate",
        duplicate: duplicateFor(viewer, strong),
      },
      409,
    );
  }
  const team = await listTeam(db);
  const requested = clean(input.ownerId) || clean(input.ownerName);
  const owner = requested
    ? team.find((member) => member.id === requested || fold(member.name) === fold(requested))
    : (team.find((member) => member.id === viewer.id) ?? {
        id: viewer.id,
        name: viewer.name,
        role: viewer.role,
      });
  if (!owner)
    throw new Failure(
      {
        error: "A megadott felelős értékesítő nem található vagy nem aktív.",
        code: "invalid_input",
      },
      400,
    );
  if (!viewer.canReassign && owner.id !== viewer.id) {
    throw new Failure(
      {
        error:
          "Ügyfelet másik kollégához csak átadási jogosultsággal rendelkező munkatárs rendelhet.",
        code: "forbidden",
      },
      403,
    );
  }
  const now = new Date().toISOString();
  const [lead] = await db
    .insert(tables.crmLeads)
    .values({
      name,
      phone,
      email,
      knownDetails: note,
      source,
      status: "open",
      ownerId: owner.id,
      ownerName: owner.name,
      createdById: viewer.id,
      createdByName: viewer.name,
      nextFollowUpAt: followUpOrDefault(undefined, now),
      updatedAt: now,
    })
    .returning();
  if (!lead) throw new Error("Az ügyfél mentése nem sikerült.");
  await db.insert(tables.crmLeadNotes).values({
    leadId: lead.id,
    kind: "created",
    body: `${source}-ből létrehozva${owner.id === viewer.id ? "" : `, felelős: ${owner.name}`}.${note ? ` Megjegyzés: ${note}` : ""}`,
    actorId: viewer.id,
    actorName: viewer.name,
    createdAt: now,
  });
  return {
    success: true,
    customer_id: String(lead.id),
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    owner_id: lead.ownerId,
    owner_name: lead.ownerName,
    source,
    created_at: lead.createdAt,
    warning: null,
  };
}

customers.post("/", async (c) => {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return Response.json(
        { success: false, error: "A kérés törzse nem érvényes JSON.", code: "invalid_input" },
        { status: 400 },
      );
    }
    const result = await createCustomer(
      createDb(c.env.DB),
      c.get("viewer"),
      {
        name: String(body.name ?? ""),
        phone: String(body.phone ?? ""),
        email: String(body.email ?? ""),
        note: String(body.note ?? ""),
        ownerId: String(body.owner_id ?? body.ownerId ?? ""),
        ownerName: String(body.owner_name ?? body.ownerName ?? ""),
      },
      "ChatGPT",
    );
    return Response.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Failure)
      return Response.json({ success: false, ...error.failure }, { status: error.status });
    console.error("Customer creation failed", error);
    return Response.json(
      { success: false, error: "Az ügyfél létrehozása most nem sikerült.", code: "server_error" },
      { status: 500 },
    );
  }
});
