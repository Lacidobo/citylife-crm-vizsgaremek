// Naptársablonok és -beállítások felhasználónként (crm_calendar_settings), optimista zárolással (revision).
import { DomainError } from "@crm/domain";
import type { SmsEnv } from "./viewing-sms";

export interface Template {
  id: string;
  name: string;
  suffix: string;
  durationMinutes: number;
  reminders: number[];
  builtin: boolean;
}
interface State {
  templates: Template[];
  preferences: { durationMinutes?: number; reminders?: number[] };
  usage: Record<string, { count: number; at: string }>;
  revision: number;
}
type Input = Record<string, any>;

/** Beépített sablonok (nem módosíthatók, a használati statisztika mégis követi őket). */
export const defaultTemplates: Template[] = [
  ["callback", "Visszahívás"],
  ["phone", "Telefonos egyeztetés"],
  ["meeting", "Találkozó"],
  ["errand", "Ügyintézés"],
  ["documents", "Dokumentumok egyeztetése"],
  ["deadline", "Határidő"],
  ["personal", "Magánprogram"],
  ["requirements", "Igény pontosítása"],
  ["offer", "Ajánlat utáni egyeztetés"],
  ["properties", "Új ingatlanok átbeszélése"],
  ["contract", "Szerződés egyeztetése"],
].map(([id, name]) => ({
  id: `builtin-${id}`,
  name: name as string,
  suffix: name as string,
  durationMinutes: 30,
  reminders: [60, 30],
  builtin: true,
}));

/** Időtartam (15–1440 perc, 15-ös lépés) és legfeljebb két emlékeztető (0–10080 perc), csökkenő sorrendben. */
export function calendarOptions(input: Input): { durationMinutes: number; reminders: number[] } {
  const durationMinutes = Number(input.durationMinutes ?? 30);
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 1440 ||
    durationMinutes % 15 !== 0
  ) {
    throw new DomainError(
      400,
      "Az időtartam 15 és 1440 perc között, 15 perces lépésekben adható meg.",
    );
  }
  const reminders = input.reminders ?? [60, 30];
  if (
    !Array.isArray(reminders) ||
    reminders.length > 2 ||
    reminders.some(
      (v) => typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 10080 || v % 15 !== 0,
    )
  ) {
    throw new DomainError(
      400,
      "Legfeljebb két, 15 perces lépésekben megadott emlékeztető használható (0–10080 perc).",
    );
  }
  return { durationMinutes, reminders: [...new Set<number>(reminders)].sort((a, b) => b - a) };
}

async function read(env: SmsEnv, userId: string): Promise<State> {
  const row = await env.DB.prepare(
    "SELECT templates,preferences,usage,revision FROM crm_calendar_settings WHERE user_id=?",
  )
    .bind(userId)
    .first<Record<string, string | number>>();
  return row
    ? {
        templates: JSON.parse(row.templates as string),
        preferences: JSON.parse(row.preferences as string),
        usage: JSON.parse(row.usage as string),
        revision: row.revision as number,
      }
    : {
        templates: [],
        preferences: { durationMinutes: 30, reminders: [60, 30] },
        usage: {},
        revision: 0,
      };
}

/** Beolvas → módosít → feltételesen ír (revision); ütközésnél legfeljebb háromszor újrapróbál. */
async function mutate(env: SmsEnv, userId: string, change: (state: State) => void): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const state = await read(env, userId);
    change(state);
    const result = await env.DB.prepare(
      `INSERT INTO crm_calendar_settings(user_id,templates,preferences,usage,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(user_id) DO UPDATE SET templates=excluded.templates,preferences=excluded.preferences,usage=excluded.usage,revision=crm_calendar_settings.revision+1,updated_at=excluded.updated_at WHERE crm_calendar_settings.revision=?`,
    )
      .bind(
        userId,
        JSON.stringify(state.templates),
        JSON.stringify(state.preferences),
        JSON.stringify(state.usage),
        new Date().toISOString(),
        state.revision,
      )
      .run();
    if (result.meta?.changes) return;
  }
  throw new DomainError(409, "A sablonok közben megváltoztak. Próbáld újra.");
}

export async function calendarSettings(env: SmsEnv, userId: string) {
  const state = await read(env, userId);
  const templates = [...defaultTemplates, ...state.templates].map((t) => ({
    ...t,
    uses: state.usage[t.id]?.count || 0,
    lastUsed: state.usage[t.id]?.at || "",
  }));
  templates.sort((a, b) => b.uses - a.uses || b.lastUsed.localeCompare(a.lastUsed));
  return {
    templates,
    preferences: { durationMinutes: 30, reminders: [60, 30], ...state.preferences },
  };
}

export async function calendarTemplateAction(env: SmsEnv, userId: string, input: Input) {
  if (input.action === "save") {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const suffix = typeof input.suffix === "string" ? input.suffix.trim() : "";
    if (!name || name.length > 80 || !suffix || suffix.length > 400)
      throw new DomainError(400, "A sablon neve 1–80, szövege 1–400 karakter lehet.");
    const id = input.id || crypto.randomUUID();
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id))
      throw new DomainError(400, "Érvénytelen sablonazonosító.");
    const options = calendarOptions(input);
    await mutate(env, userId, (state) => {
      const existing = state.templates.findIndex((t) => t.id === id);
      if (existing < 0 && state.templates.length >= 50)
        throw new DomainError(400, "Legfeljebb 50 saját sablon menthető.");
      const template: Template = { id, name, suffix, ...options, builtin: false };
      if (existing < 0) state.templates.push(template);
      else state.templates[existing] = template;
    });
  } else if (input.action === "delete") {
    await mutate(env, userId, (state) => {
      if (!state.templates.some((t) => t.id === input.id))
        throw new DomainError(404, "A saját sablon nem található.");
      state.templates = state.templates.filter((t) => t.id !== input.id);
      delete state.usage[input.id];
    });
  } else throw new DomainError(400, "Ismeretlen sablonművelet.");
  return calendarSettings(env, userId);
}

/** Az utoljára használt beállítások és a sablon-használati számlálók mentése egy esemény exportja után. */
export async function rememberCalendar(env: SmsEnv, userId: string, input: Input): Promise<void> {
  const options = calendarOptions(input);
  let ids: unknown;
  try {
    ids = input.templateIds
      ? JSON.parse(input.templateIds)
      : input.templateId
        ? [input.templateId]
        : [];
  } catch {
    throw new DomainError(400, "Hibás sablonlista.");
  }
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.some((id) => typeof id !== "string" || id.length > 80)
  )
    throw new DomainError(400, "Hibás sablonlista.");
  await mutate(env, userId, (state) => {
    state.preferences = options;
    for (const id of new Set<string>(ids as string[])) {
      if ([...defaultTemplates, ...state.templates].some((t) => t.id === id)) {
        const previous = state.usage[id] || { count: 0 };
        state.usage[id] = { count: previous.count + 1, at: new Date().toISOString() };
      }
    }
  });
}
