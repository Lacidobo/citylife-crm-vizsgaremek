# Üzembe helyezés és adatátvétel

Ez az útmutató a staging környezet létrehozását, a deploy lépéseit és az adatok/R2 átvételét írja le.
A régi rendszer (`citylifecrm`) a paritás bizonyításáig érintetlen marad; a két rendszer soha nem használ
közös D1-t vagy R2-t.

## 1. Előfeltételek

- Cloudflare-fiók R2-vel. A `wrangler.jsonc` szándékosan nem tartalmaz `account_id`-t: a Wrangler a
  bejelentkezett fiókot használja, vagy a `CLOUDFLARE_ACCOUNT_ID` környezeti változót.
- `pnpm install` és `pnpm --filter @crm/api exec wrangler login`.
- A repóban nincs valódi adat és titok. Az alábbi parancsokban a `<...>` helyőrzőket kell kitölteni.

Hozd létre a staging erőforrásokat (a nevek a `wrangler.jsonc`-vel egyezzenek):

```sh
wrangler d1 create citylifecrm2-staging
wrangler r2 bucket create citylifecrm2-documents
wrangler r2 bucket create citylifecrm2-fresh-meat
# staging (a wrangler.jsonc env.staging külön bucketeket használ)
wrangler r2 bucket create citylifecrm2-documents-staging
wrangler r2 bucket create citylifecrm2-fresh-meat-staging
```

A visszakapott D1 `database_id`-t írd a `wrangler.jsonc` `env.staging.d1_databases[0]` mezőjébe.
A két éles bucket a gyökér `r2_buckets` alatt van; a staging a saját `-staging` bucketjeit használja,
így a két környezet nem írja felül egymás objektumait.

Hozz létre egy Cloudflare Access alkalmazást a staging hosztnévre, és az AUD-tagot írd az
`ACCESS_AUDIENCE` változóba. A `ACCESS_TEAM_DOMAIN` a csapat domainje (pl. `valami.cloudflareaccess.com`).

## 2. Titkok beállítása

Csak a nevek szerepelnek a repóban; az értékeket a `wrangler secret put` kéri be:

```sh
cd apps/api
for name in FIRECRAWL_API_KEY OPENAI_API_KEY GOOGLE_SERVICE_ACCOUNT_JSON \
            VAPID_SERVER_PUBLIC_KEY VAPID_SERVER_PRIVATE_KEY VAPID_SUBJECT; do
  wrangler secret put "$name" --env staging
done
```

- `FIRECRAWL_API_KEY`: üzleti hirdetéskeresés és nyilatkozat-előnézet.
- `OPENAI_API_KEY`: csak akkor kell, ha a jövőben AI-funkciót kapcsolsz be; az alap rendszer nem használja.
- `GOOGLE_SERVICE_ACCOUNT_JSON`: naptár-szinkron, ha él.
- `VAPID_*`: push. Ha nincs beállítva, a `CRM_PUSH_ENABLED=false` marad, és a felület letiltva jelzi.

Ellenőrzés:

```sh
wrangler secret list --env staging
```

## 3. Migráció és deploy

A web build a Worker statikus eszközeibe kerül (`apps/api/public`), ezért előbb build, aztán migráció, végül deploy:

```sh
pnpm --filter @crm/web build
cd apps/api
wrangler d1 migrations apply citylifecrm2-staging --env staging --remote
wrangler deploy --env staging
```

A `deploy:staging` script ugyanezt a deploy lépést futtatja. A CI `deploy-staging.yml` workflowja
kézzel indítható (`workflow_dispatch`), és a `deploy-staging` szó beírásával erősíti meg a műveletet.
A workflow a `CLOUDFLARE_API_TOKEN` és a `CLOUDFLARE_ACCOUNT_ID` repository-secreteket használja; a token
csak a szükséges fiók-erőforrásokra legyen jogosult.

Az élesítés automatikus (2026-10-28 óta): a `citylifecrm2-api` Worker Cloudflare Workers Builds-szel a
`main` branchre van kötve, minden push után buildel és deployol. A dashboardon (Settings → Builds) beállítva:

- Root directory: `/`
- Build command: `pnpm --filter @crm/web build`
- Deploy command: `cd apps/api && npx wrangler d1 migrations apply citylifecrm2 --remote && npx wrangler deploy --env=""`

Kézi éles deploy ugyanez a két parancs az `apps/api` mappából; az üres `--env` a gyökér (éles) konfigurációt választja.

Migráció előtt ellenőrizd, hogy a `wrangler.jsonc`-ben nincs `00000000-0000-0000-0000-000000000000` helyőrző:

```sh
grep -n "00000000-0000-0000-0000-000000000000" apps/api/wrangler.jsonc
```

## 4. Adatátvétel a régi D1-ből

Az élő séma a `packages/db/migrations/0000_baseline.sql` (2026-10-27-i állapot), ezért a táblák közvetlenül
átvehetők. Az export személyes adatot tartalmaz: kizárólag helyben, a `backups/` (gitignore) alatt tárold,
és ne commitold.

```sh
# Régi rendszer (a régi repóban / a régi Worker könyvtárában)
wrangler d1 export citylifecrm --remote --no-schema --output=../../backups/old-data.sql

# Új staging adatbázis
cd apps/api
wrangler d1 execute citylifecrm2-staging --env staging --remote --file=../../backups/old-data.sql
```

Ha a régi export tartalmaz olyan táblát/oszlopot, ami az új sémában nincs, azt előbb szűrd ki. Az import
sorrendje a külső kulcsok miatt: `crm_users` → ügyfelek/ingatlanok → párosítások → megtekintések →
dokumentumok → audit. Nagy fájlnál darabold (`--file` több részletben), mert a D1 execute mérethatáros.

Ellenőrzés (a számoknak egyezniük kell a régi riportokkal):

```sh
wrangler d1 execute citylifecrm2-staging --env staging --remote \
  --command "SELECT 'users', COUNT(*) FROM crm_users UNION ALL SELECT 'leads', COUNT(*) FROM crm_leads"
```

## 5. R2 átvétel

A dokumentumok és a Fresh Meat fotók kulcsai változatlanok, ezért a hivatkozások átvétel után működnek.
Ajánlott az S3-kompatibilis `rclone` (a bucketek nem nyilvánosak):

```sh
rclone copy old-docs:citylifecrm-documents new-docs:citylifecrm2-documents-staging --checksum --progress
rclone copy old-docs:citylifecrm-fresh-meat new-docs:citylifecrm2-fresh-meat-staging --checksum --progress
```

Élesítéskor ugyanez a `-staging` utótag nélküli bucketekre fut.

Kis mennyiségnél a `wrangler r2 object get/put` is elég. Átvitel után hasonlítsd össze az objektumszámot és
a méretet; a `documents` és `fresh_meat_photos` táblákban tárolt kulcsokra mintával ellenőrizd a letöltést.

## 6. Füstteszt

1. `GET /healthz` → bejelentkezés után `{"ok":true,"db":"up"}` (Access nélkül 302 a loginra).
2. Access-bejelentkezés, majd `/api/crm` betölt (a viewer és a csapat látszik).
3. Irányítópult, ügyféllista, ügyfélkarton, új ügyfél (duplikátum-panel is).
4. Megtekintés rögzítése, visszaigazoló SMS előkészítése, ICS letöltés.
5. Nyilatkozat véglegesítése: előnézet 1240×1754, PDF 200, megosztás naplózva.
6. Fresh Meat: ingatlan fotóval, vevőkeresés, ajánlat (hivatalos telefon beállítva).
7. Audit: aktivitás/belépés/tevékenység riport, CSV export.
8. Beállítások: profil, értesítési preferenciák, munkatárs CRUD; push csak VAPID-dal.

## 7. Élesítés és visszaállítás

- A régi rendszer addig marad éles, amíg a fenti füstteszt a stagingen hibátlan.
- Élesítés: a staging erőforrások éles értékeivel ismételd meg a 2–5. lépést, majd állítsd át a DNS-t/Access-t.
- Átállás után a régi rendszerbe ne írjon senki; a két rendszer adatai ne szinkronizálódjanak.
- Visszaállítás: DNS/Access visszaállítása a régi Workerre; az új rendszer addig nem fogad írást.
- Őrizd meg az átvétel előtti D1-exportot és az R2 objektumlistát a visszaellenőrzéshez.

## 8. Belépő oldal (`/auth/login`)

A Worker nyilvános, adatot nem tartalmazó belépő oldalt ad a `/auth/login` útvonalon (a régi CRM belépő
oldalának arculatával, beágyazott képekkel, szigorú CSP-vel). A „Belépés Google-fiókkal” gomb a
`/auth/enter`-re visz, ami az Access mögött van: a Google-belépés után a CRM főoldalára irányít.

Hogy bejelentkezés nélkül is látszódjon, az Access-alkalmazás Worker-célpontjában két útvonal nyilvános
(`behavior: public`): a `/auth/login` és a `/`. A főoldalon a Worker maga ellenőrzi az Access-belépést
(`CF_Authorization` süti): ha nincs érvényes, a `/auth/login`-ra irányít, ha van, a CRM felületét adja. Minden
más útvonal (az `/api/*` is) az Access mögött marad.

Ellenőrzés: `curl -sI https://citylifecrm2.pelda.workers.dev/auth/login` → 200, ugyanez `/`-re → 302
a `/auth/login`-ra, `/api/me`-re → 302 az Access felé.

A CRM felülete lejárt munkamenetnél és hozzáférés nélküli fióknál ugyanezt az arculatot mutatja (kilépés /
másik fiók).

## 9. Admin beállítások

A funkciókapcsolók, az aktivitásmérés, az e-mail aliasok, a reggeli lista, a push és a vezető az
Adminisztráció oldalon szerkeszthető (`crm_app_settings`). A `wrangler.jsonc` `vars` értékei ilyenkor csak
alapértékek: ha egy beállításhoz nincs sor az adatbázisban, a `vars` érvényes. Deploy előtt futtasd a
`0002_admin_settings_and_log.sql` migrációt:

```sh
pnpm --filter @crm/api exec wrangler d1 migrations apply citylifecrm2 --remote
```
