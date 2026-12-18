// HTTP-szintű összehasonlítás a régi (oracle) és az új API között.
// Használat: node tools/oracle/compare.mjs http://127.0.0.1:8799 http://127.0.0.1:8798
// Mindkét szerver ugyanazzal a sémával és szintetikus felhasználókkal indul (lásd tools/oracle/README.md);
// ugyanazt a kérés-sorozatot kapják, és a (maszkolt) válaszok státusza + törzse egyeznie kell.
const [legacyBase, nextBase] = process.argv.slice(2);
if (!legacyBase || !nextBase) throw new Error("Két alap-URL kell: <régi> <új>");

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;
const TODAY = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g; // SQLite CURRENT_TIMESTAMP
const mask = (value) => {
  if (typeof value === "string") return value.replace(ISO, "<TS>").replace(TODAY, "<TS>");
  if (Array.isArray(value)) return value.map(mask);
  // A kulcsok sorrendje nem számít (a JSON-objektum rendezetlen), ezért rendezve hasonlítjuk össze.
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, mask(v)]),
    );
  return value;
};

async function send(base, step) {
  const headers = { Cookie: `__crm_synthetic_user=${step.user}` };
  let body;
  if (step.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(step.json);
  }
  if (step.method !== "GET") headers.Origin = base;
  const response = await fetch(`${base}${step.path}`, {
    method: step.method,
    headers,
    body,
    redirect: "manual",
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text.slice(0, 200);
  }
  return { status: response.status, body: mask(parsed) };
}

const get = (user, path) => ({ user, method: "GET", path, label: `GET ${path} (${user})` });
const crm = (user, json, label) => ({
  user,
  method: "POST",
  path: "/api/crm",
  json,
  label: label ?? `${json.action} (${user})`,
});

const lead = {
  action: "create_lead",
  name: "Kiss Árpád",
  phone: "06 30 111 2222",
  email: "Arpad@Example.test",
  propertyType: "csaladi haz",
  city: "Debrecen",
  maxBudget: "60",
  roomCount: "3",
  requiredConditions: "lift",
};
const steps = [
  get("szilagyi-laszlo", "/api/crm?projection=viewer"),
  get("szilagyi-laszlo", "/api/crm"),
  crm("szilagyi-laszlo", { action: "create_lead" }, "create_lead: név nélkül"),
  crm("szilagyi-varga-anna", lead, "create_lead (eladó)"),
  crm(
    "feher-aniko",
    { ...lead, name: "Más", phone: "+36301112222" },
    "create_lead: duplikált telefon",
  ),
  crm(
    "feher-aniko",
    { ...lead, name: "Nagy Éva", phone: "", email: "" },
    "create_lead (másik eladó)",
  ),
  crm(
    "szilagyi-varga-anna",
    { ...lead, name: "Szoba", phone: "", email: "", roomCount: "két" },
    "create_lead: hibás szobaszám",
  ),
  crm(
    "szilagyi-varga-anna",
    { ...lead, name: "Forrás", phone: "", email: "", searchCityLife: false, searchPrivate: false },
    "create_lead: nincs forrás",
  ),
  get("szilagyi-varga-anna", "/api/crm"),
  get("feher-aniko", "/api/crm"),
  crm("szilagyi-varga-anna", { action: "add_note", leadId: 1, body: "Visszahívtam", kind: "note" }),
  crm(
    "szilagyi-laszlo",
    {
      action: "add_note",
      leadId: 1,
      nextFollowUpAt: "2030-01-05",
      nextFollowUpNote: "Hívás",
      kind: "follow_up",
    },
    "add_note follow_up (admin)",
  ),
  crm("feher-aniko", { action: "add_note", leadId: 1, body: "idegen" }, "add_note idegen ügyfélre"),
  crm("szilagyi-varga-anna", { action: "add_note", leadId: 1 }, "add_note: üres"),
  crm("szilagyi-varga-anna", {
    action: "set_followup",
    leadId: 1,
    nextFollowUpAt: "2030-02-02",
    nextFollowUpNote: "Új",
  }),
  crm("szilagyi-varga-anna", {
    action: "update_lead",
    leadId: 1,
    city: "Hajdúszoboszló",
    status: "viewing",
    note: "Egyeztetés",
  }),
  crm(
    "szilagyi-varga-anna",
    { action: "update_lead", leadId: 1, searchCityLife: false, searchPrivate: false },
    "update_lead: nincs forrás",
  ),
  crm("szilagyi-varga-anna", {
    action: "update_customer_profile",
    leadId: 1,
    name: "Kiss Árpád",
    phone: "+36301112222",
    email: "uj@example.test",
    address: "Piac u. 1",
  }),
  crm(
    "szilagyi-varga-anna",
    { action: "update_customer_profile", leadId: 1, name: "", phone: "", email: "", address: "" },
    "update_customer_profile: név nélkül",
  ),
  crm("szilagyi-varga-anna", {
    action: "create_match",
    leadId: 1,
    sourceCategory: "private",
    title: "Lakás Józsán",
    url: "https://www.ingatlan.com/123456",
    price: "40 M Ft",
  }),
  crm(
    "szilagyi-varga-anna",
    {
      action: "create_match",
      leadId: 1,
      sourceCategory: "private",
      title: "Ugyanaz",
      url: "https://ingatlan.com/123456/",
    },
    "create_match: duplikált URL",
  ),
  crm(
    "szilagyi-varga-anna",
    { action: "create_match", leadId: 1, sourceCategory: "x", title: "T" },
    "create_match: rossz forrás",
  ),
  crm(
    "szilagyi-varga-anna",
    { action: "create_match", leadId: 1, sourceCategory: "phantom", reference: "F-0001" },
    "create_match: nemlétező fantom",
  ),
  crm("szilagyi-varga-anna", {
    action: "create_matches",
    leadId: 1,
    matches: [
      { sourceCategory: "private", title: "A", url: "https://ingatlan.com/222" },
      { sourceCategory: "private", title: "B", url: "https://ingatlan.com/123456" },
    ],
  }),
  crm(
    "szilagyi-varga-anna",
    { action: "create_matches", leadId: 1, matches: [] },
    "create_matches: üres",
  ),
  crm("szilagyi-varga-anna", {
    action: "update_match",
    leadId: 1,
    matchId: 1,
    status: "viewing",
    note: "Megnéztük",
  }),
  crm(
    "szilagyi-varga-anna",
    { action: "update_match", leadId: 1, matchId: 99 },
    "update_match: nemlétező",
  ),
  crm(
    "szilagyi-varga-anna",
    { action: "assign_lead", leadId: 1, ownerId: "feher-aniko" },
    "assign_lead jogosultság nélkül",
  ),
  crm("szilagyi-laszlo", {
    action: "assign_lead",
    leadId: 1,
    ownerId: "feher-aniko",
    reason: "Szabadság",
  }),
  crm(
    "szilagyi-laszlo",
    { action: "assign_lead", leadId: 1, ownerId: "senki" },
    "assign_lead: ismeretlen kolléga",
  ),
  crm("feher-aniko", { action: "close_lead", leadId: 1, reason: "valami" }, "close_lead: rossz ok"),
  crm("feher-aniko", {
    action: "close_lead",
    leadId: 1,
    reason: "bought_elsewhere",
    note: "Máshol vett",
  }),
  crm("feher-aniko", { action: "reopen_lead", leadId: 1 }),
  crm("feher-aniko", { action: "nincs-ilyen", leadId: 1 }, "ismeretlen akció"),
  crm("feher-aniko", { action: "update_lead" }, "azonosító nélkül"),
  crm("feher-aniko", { action: "update_lead", leadId: 999 }, "nemlétező lead"),
  get("feher-aniko", "/api/crm"),
  get("szilagyi-laszlo", "/api/crm"),
  get("feher-aniko", "/api/notifications"),
  get("szilagyi-varga-anna", "/api/notifications"),
  {
    user: "feher-aniko",
    method: "POST",
    path: "/api/notifications",
    json: { action: "mark_all_read" },
    label: "notifications mark_all_read",
  },
  {
    user: "feher-aniko",
    method: "POST",
    path: "/api/notifications",
    json: { action: "preferences", morningDigest: false },
    label: "notifications preferences (nem admin)",
  },
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/notifications",
    json: { action: "preferences", morningDigest: false },
    label: "notifications preferences (admin)",
  },
  get("szilagyi-laszlo", "/api/notifications"),
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/customers",
    json: { name: "Teszt Elek", phone: "06 20 111 2222", email: "T@E.hu", note: "Hívott" },
    label: "customers: siker",
  },
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/customers",
    json: { name: "Más", phone: "+36201112222" },
    label: "customers: duplikált",
  },
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/customers",
    json: { name: "", phone: "1" },
    label: "customers: hibás",
  },
  get("feher-aniko", "/api/admin/users"),
  get("szilagyi-laszlo", "/api/admin/users"),
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/admin/users",
    json: { action: "toggle_user", userId: "szilagyi-laszlo" },
    label: "admin: saját kikapcsolás",
  },
  {
    user: "szilagyi-laszlo",
    method: "POST",
    path: "/api/admin/users",
    json: { action: "create_user", name: "Új Kolléga", email: "UJ@Example.test", role: "sales" },
    label: "admin: új felhasználó (id véletlen)",
  },
  get("szilagyi-laszlo", "/api/phantom-properties"),
  get("szilagyi-laszlo", "/api/orient-available-units"),
  get("szilagyi-laszlo", "/api/commitment-documents"),
  get("szilagyi-laszlo", "/api/viewing-statements?standalone=1"),
  get("szilagyi-laszlo", "/api/viewing-sms?capabilities=1"),
  get("feher-aniko", "/api/viewing-sms?capabilities=1"),
  get("szilagyi-laszlo", "/api/namedays?summary=1"),
  get("szilagyi-laszlo", "/api/calendar-templates"),
  get("szilagyi-laszlo", "/api/customer-screenshot"),
];

// A véletlen azonosítókat és a belépő-függő mezőket tartalmazó lépések összevetése enyhített.
const loose = new Set(["admin: új felhasználó (id véletlen)"]);
const maskUserIds = (value) =>
  JSON.parse(JSON.stringify(value).replace(/uj-kolleg[a-z]*-[0-9a-f]{8}/g, "<USER-ID>"));

let failed = 0;
for (const step of steps) {
  const [a, b] = await Promise.all([send(legacyBase, step), send(nextBase, step)]);
  const [x, y] = loose.has(step.label) ? [maskUserIds(a), maskUserIds(b)] : [a, b];
  const same = JSON.stringify(x) === JSON.stringify(y);
  if (!same) failed++;
  console.log(
    `${same ? "OK  " : "DIFF"} ${a.status}${a.status === b.status ? "" : `≠${b.status}`}  ${step.label ?? `${step.method} ${step.path}`}`,
  );
  if (!same && process.env.VERBOSE)
    console.log(
      "  régi:",
      JSON.stringify(x).slice(0, 600),
      "\n  új:  ",
      JSON.stringify(y).slice(0, 600),
    );
}
console.log(`\n${steps.length - failed}/${steps.length} lépés azonos`);
process.exit(failed ? 1 : 0);
