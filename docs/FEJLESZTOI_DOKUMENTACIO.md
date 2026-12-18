# Fejlesztői dokumentáció

## 1. Áttekintés

A City Life CRM egy monorepóba szervezett, teljes egészében TypeScriptben írt webalkalmazás. A felület
egy React SPA, a szerveroldal egy Hono-alapú REST API. Mindkettőt egyetlen Cloudflare Worker szolgálja
ki: a Worker adja az API-t, a statikus felületet pedig a Worker „assets” funkciója. Az adatok
Cloudflare D1 (SQLite) adatbázisban, a fájlok (PDF-ek, fotók) R2 objektumtárban vannak.

```
 Böngésző (React SPA, PWA)
        │  HTTPS, JSON (fetch + TanStack Query)
        ▼
 Cloudflare Access ── Google-belépés, JWT a kérés fejlécében
        │
        ▼
 Cloudflare Worker (apps/api)
   ├─ /            → belépés-ellenőrzés, majd az SPA (index.html)
   ├─ /auth/*      → belépő oldal, helyi fejlesztői belépés
   ├─ /api/*       → Hono útvonalak → szolgáltatások → Drizzle ORM
   ├─ scheduled()  → cron: emlékeztetők, reggeli összesítő
   └─ statikus eszközök (apps/web build)
        │                     │
        ▼                     ▼
   D1 (SQLite)           R2 (dokumentumok, fotók)
```

## 2. Csomagok és rétegek

| Csomag            | Felelősség                                                                                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | React 19 SPA. `pages/` az útvonalak, `components/` az újrahasznosítható elemek, `api/` a típusos API-kliens, `lib/` a felületi logika (formázás, PDF-renderelés, naptárexport).                                                 |
| `apps/api`        | Hono alkalmazás. `routes/` (HTTP-réteg, bemenet-ellenőrzés), `services/` (üzleti műveletek, adatbázis-hozzáférés), `middleware/` (hitelesítés, CSRF, audit, beállítások), `lib/` (Access JWT, Web Push), `scheduled.ts` (cron). |
| `packages/domain` | Keretrendszer-független, tiszta függvények: dátum- és munkanap-számítás, telefonszám-normalizálás, névnapok, párosítási szabályok, dokumentumszövegek. Nincs I/O, ezért gyorsan és teljesen tesztelhető.                        |
| `packages/db`     | Drizzle séma (`src/schema.ts`) és a verziózott SQL-migrációk (`migrations/`), bemutató seed (`seed/demo.sql`).                                                                                                                  |
| `packages/shared` | Közös Zod-sémák (környezeti változók, szerepkörök).                                                                                                                                                                             |

A függőségek iránya egyirányú: `web → domain`, `api → domain, db, shared`. A `domain` semmitől nem
függ.

## 3. Adatbázis

- **Motor:** Cloudflare D1 (SQLite). Helyben a Wrangler egy SQLite-fájllal szimulálja.
- **Séma:** `packages/db/migrations/*.sql`. A `0000_baseline.sql` a kiinduló séma, minden további
  változás külön, sorszámozott migráció. Migrációt utólag nem szerkesztünk.
- **ORM:** Drizzle. A `schema.ts` a migrációkból generált, típusos leírás.
- **Integritás:** a fontos szabályokat az adatbázis is kikényszeríti (`CHECK` feltételek, idegen kulcsok,
  triggerek). Ilyen például az irodafoglalások ütközésvizsgálata
  (`0011_office_bookings.sql`) és a megosztott ügyfelek kontaktadatainak szinkronja
  (`0017_shared_customer_workspaces.sql`).

Főbb táblák:

| Tábla                                                         | Tartalom                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `crm_users`                                                   | munkatársak: szerepkör, aktív állapot, jogosultsági jelzők, szolgáltatói adatok |
| `crm_leads`                                                   | ügyfelek: elérhetőség, keresési feltételek, állapot, felelős, következő teendő  |
| `crm_lead_notes`                                              | ügyfél-előzmények (jegyzetek, rendszeresemények)                                |
| `crm_shared_customers`                                        | munkatársak között megosztott ügyfélkontakt                                     |
| `crm_properties`, `crm_property_matches`                      | ingatlanok és ügyfél–ingatlan párosítások                                       |
| `crm_viewing_statements` (+ `_events`)                        | megtekintési nyilatkozatok és eseménynaplójuk                                   |
| `crm_commitment_documents` (+ `_events`)                      | egyéb okiratok                                                                  |
| `crm_tasks`                                                   | feladatok határidővel, felelőssel, partnerkapcsolattal                          |
| `crm_office_bookings`                                         | irodafoglalások résztvevőkkel                                                   |
| `crm_projects`                                                | lakásprojektek testreszabható oszlopokkal                                       |
| `crm_partners`, `crm_partner_categories`, `crm_partner_notes` | külső partnerek                                                                 |
| `crm_notifications`, `crm_push_subscriptions`                 | értesítési központ és Web Push feliratkozások                                   |
| `crm_audit_events`, `crm_audit_logins`, `crm_usage_*`         | audit és aktivitásmérés                                                         |
| `crm_app_settings`                                            | adminból szerkeszthető beállítások (funkciókapcsolók stb.)                      |

## 4. API

Minden `/api/*` végpont hitelesített, és JSON-t ad vissza. Hibánál a válasz alakja
`{ "error": "<magyar üzenet>", "code": "<opcionális kód>" }`, a megfelelő HTTP-státusszal
(400 hibás bemenet, 401 nincs belépés, 403 nincs jogosultság, 404 nem található, 409 ütközés).

| Útvonal                                                          | Funkció                                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /healthz`                                                   | állapotjelzés (adatbázis-kapcsolattal)                                                                  |
| `/api/crm`                                                       | ügyfelek, jegyzetek, párosítások, állapotváltás (akció-alapú `POST`, a régi rendszerrel kompatibilisen) |
| `/api/customers`, `/api/customer-sharing`                        | ügyfélkarton, megosztás                                                                                 |
| `/api/work`, `/api/customer-calendar`, `/api/calendar-templates` | feladatok, naptár                                                                                       |
| `/api/office-bookings`                                           | irodafoglalás                                                                                           |
| `/api/projects`                                                  | projektek                                                                                               |
| `/api/partners`                                                  | partnerek                                                                                               |
| `/api/viewing-statements`, `/api/commitment-documents`           | nyilatkozatok, okiratok (PDF tárolás R2-ben)                                                            |
| `/api/property-offers`                                           | ajánlat e-mail                                                                                          |
| `/api/notifications`                                             | értesítési központ, push feliratkozás                                                                   |
| `/api/profile`                                                   | saját profil, beállítások                                                                               |
| `/api/admin`, `/api/admin/users`                                 | adminisztráció, munkatársak                                                                             |
| `/api/viewing-sms`, `/api/namedays`                              | megtekintési emlékeztetők, névnapok                                                                     |
| `/api/crm-audit`                                                 | audit kimutatások                                                                                       |

A bemeneteket a route-réteg ellenőrzi (Zod és saját validátorok), mielőtt a szolgáltatásréteghez
kerülnének.

## 5. Biztonság

- **Hitelesítés:** élesben Cloudflare Access. A Worker minden kérésnél ellenőrzi a
  `Cf-Access-Jwt-Assertion` JWT aláírását (JWKS), kiállítóját, célközönségét (AUD) és lejáratát
  (`apps/api/src/lib/access.ts`). Hiba esetén elutasít (fail-closed).
- **Jogosultság:** a JWT e-mail-címe alapján betöltött `crm_users` sor dönt. Inaktív vagy ismeretlen
  felhasználó 403-at kap. Az értékesítő csak a saját és a vele megosztott ügyfeleit éri el; ezt a
  szolgáltatásréteg minden lekérdezésnél kikényszeríti.
- **CSRF:** módosító kérés csak azonos eredetről fogadható el (`Origin` és `Sec-Fetch-Site` ellenőrzés).
- **Helyi fejlesztés:** `CRM_AUTH_MODE=synthetic` mellett egy süti azonosítja a felhasználót, de ez
  kizárólag `localhost`-on működik; minden más hoszton 503 vagy 404 a válasz.
- **Titkok:** csak `wrangler secret`-ként léteznek. A repó csak a neveket tartalmazza
  (`apps/api/.dev.vars.example`).
- **Biztonsági fejlécek:** a belépő oldal szigorú CSP-t, `no-store`-t és `nosniff`-et küld.

## 6. Ütemezett feladatok

A `wrangler.jsonc` két cron-triggert definiál (`apps/api/src/scheduled.ts`):

- `* * * * *`: esedékes megtekintési emlékeztetők és értesítések kiküldése;
- `0 6,7 * * *`: reggeli feladatösszesítő (a nyári és téli időszámítás miatt két időpont, a kód dönti
  el, melyik a helyi 8 óra).

## 7. Tesztelési stratégia

| Szint             | Hol                          | Eszköz                               | Mit ellenőriz                                                                                             |
| ----------------- | ---------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Egységteszt       | `packages/domain/test`       | Vitest                               | tiszta üzleti szabályok, határesetek                                                                      |
| Paritásteszt      | `*.parity.test.ts`           | Vitest                               | az új implementáció a régi rendszer kódjával azonos eredményt ad (a régi logika a `test/legacy` mappában) |
| Integrációs teszt | `apps/api/test`              | Vitest + `@cloudflare/vitest-plugin` | valódi Worker-futtatókörnyezet és D1: végpontok, jogosultság, hibaágak, migrációk                         |
| Komponensteszt    | `apps/web/src/**/*.test.tsx` | Vitest + Testing Library + jsdom     | felületi viselkedés, űrlapok, renderelt PDF-tartalom                                                      |
| Migrációs próba   | `packages/db/test/*.py`, CI  | sqlite3 + Python                     | a migrációk meglévő adatokon is helyesen futnak                                                           |

Futtatás: `pnpm test` (összes), vagy csomagonként, pl. `pnpm --filter @crm/api test`. A CI
(`.github/workflows/ci.yml`) minden pushnál lintet, típusellenőrzést, teszteket, buildet és
migrációs próbákat futtat.

Példa egy integrációs tesztre (`apps/api/test/dev-login.test.ts`):

```ts
it("éles (Access) módban és nem helyi hoszton nem érhető el", async () => {
  const access = await login("http://localhost/auth/dev-login?user=sales1", {
    CRM_AUTH_MODE: "access",
  });
  expect(access.status).toBe(404);
  expect(access.headers.get("Set-Cookie")).toBeNull();
});
```

## 8. Fejlesztési folyamat és kódolási szabályok

- Minden változás külön branchen, pull requesten keresztül kerül a `main`-be. A CI-nak zöldnek kell
  lennie.
- Új modulnál a sorrend: **specifikáció** (`docs/spec/`) → **implementáció** → **teszt**.
- Formázás és lint: Biome (`pnpm format`, `pnpm lint`), 100 karakteres sorhossz.
- Szigorú TypeScript (`strict`).
- Az üzleti szabály a `packages/domain`-be kerül, a route csak a bemenetet ellenőrzi és
  szolgáltatást hív.
- Adatbázis-változás mindig új migrációval jár, a régit nem szerkesztjük.
- Személyes adat (adatbázis-export, mentés) nem kerülhet a repóba (`.gitignore`: `backups/`,
  `*.sqlite`).

## 9. Továbbfejlesztési lehetőségek

- Végponttól végpontig tartó böngészős tesztek (Playwright) a fő munkafolyamatokra; egy kezdeti
  szkript már van: `apps/web/e2e/`.
- OpenAPI-leírás generálása a Zod-sémákból.
- Többnyelvű felület (jelenleg csak magyar).
