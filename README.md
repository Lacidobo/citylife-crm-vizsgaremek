# City Life CRM – ingatlaniroda ügyfélkezelő rendszer

**Szoftverfejlesztő és -tesztelő vizsgaremek**

|           |                                |
| --------- | ------------------------------ |
| Vizsgázó  | _kitöltendő_                   |
| Képzés    | Szoftverfejlesztő és -tesztelő |
| Intézmény | _kitöltendő_                   |
| Konzulens | _kitöltendő_                   |
| Év        | 2026                           |

A City Life CRM egy ingatlaniroda belső, böngészőből és telefonról is használható ügyfélkezelő
webalkalmazása. Az értékesítők ebben rögzítik a vevő- és eladó ügyfeleket, és itt követik az
érdeklődőket a megtekintésen át a lezárásig. Itt párosítják az ügyfeleket az ingatlanokkal, itt
készítik az ajánlatokat és a megtekintési nyilatkozatokat (PDF, aláírással), és itt kezelik a
feladatokat, a naptárt és az irodafoglalást. A vezető összesítőket és aktivitási kimutatásokat lát.

A rendszer valódi, élesben használt ingatlaniroda-szoftver újraírása. **A repóban szereplő összes
név, cím, telefonszám és e-mail-cím kitalált**, valódi ügyféladat nincs benne.

## Tartalom

- [Fő funkciók](#fő-funkciók)
- [Technológiák](#technológiák)
- [Gyors indítás](#gyors-indítás-helyi-futtatás)
- [Tesztelés](#tesztelés)
- [Projektszerkezet](#projektszerkezet)
- [Dokumentáció](#dokumentáció)

## Fő funkciók

- **Ügyfélkezelés:** vevő és eladó ügyfelek felvétele, keresés, szűrés. Állapotok: nyitott,
  megtekintés, utánkövetés, lezárt. Előzmények (jegyzetek) vezetése, duplikátumszűrés, ügyfélmegosztás
  munkatársak között.
- **Ingatlanok és párosítás:** az ügyfél keresési feltételei (város, ár, alapterület, szobaszám stb.)
  alapján ingatlanpárosítás, ajánlat összeállítása és PDF-ben küldése.
- **Megtekintési nyilatkozat:** többoldalas PDF-dokumentum generálása, ügyfél-aláírás érintőképernyőn,
  végleges példány archiválása.
- **Feladatok és naptár:** utánkövetési határidők, saját és csapatfeladatok, havi és heti naptárnézet,
  „Hozzáadás a naptárhoz” (Google / Apple) export.
- **Irodafoglalás:** tárgyalók foglalása ütközésvizsgálattal, meghívottakkal és visszajelzéssel.
- **Projektek:** új építésű lakásprojektek, testreszabható oszlopokkal.
- **Partnerek:** külső szakemberek (ügyvéd, energetikus, értékbecslő stb.) nyilvántartása.
- **Értesítési központ:** alkalmazáson belüli és push értesítések (Web Push, VAPID).
- **Szerepkörök és jogosultság:** `admin` és `sales` szerep. Az értékesítő csak a saját ügyfeleit
  látja, a vezető mindet.
- **Adminisztráció és audit:** munkatársak kezelése, funkciókapcsolók, aktivitásmérés, belépési napló.
- **Névnapok:** a magyar névnaptár alapján emlékeztet az ügyfelek névnapjára.

## Technológiák

| Réteg         | Technológia                                                                     |
| ------------- | ------------------------------------------------------------------------------- |
| Nyelv         | TypeScript 5.9 (szigorú mód)                                                    |
| Frontend      | React 19, React Router 7, TanStack Query 5, Vite                                |
| Backend       | Hono 4 (REST API) Cloudflare Workers futtatókörnyezeten                         |
| Adatbázis     | Cloudflare D1 (SQLite), Drizzle ORM, verziózott SQL-migrációk                   |
| Fájltárolás   | Cloudflare R2 (dokumentumok, fotók)                                             |
| Validáció     | Zod                                                                             |
| Hitelesítés   | Cloudflare Access (Google-belépés, JWT-ellenőrzés), helyben szintetikus belépés |
| Tesztelés     | Vitest, Testing Library, `@cloudflare/vitest-plugin` (valódi D1 a tesztekben)   |
| Kódminőség    | Biome (lint + formázás), `tsc` típusellenőrzés                                  |
| CI            | GitHub Actions (lint, típusellenőrzés, tesztek, build, migrációs próbák)        |
| Csomagkezelés | pnpm workspaces (monorepo)                                                      |

## Gyors indítás (helyi futtatás)

Előfeltétel: **Node.js 22+** és **pnpm 10** (`corepack enable`). Cloudflare-fiók a helyi futtatáshoz
nem kell: a Wrangler helyben szimulálja a D1-et és az R2-t.

```sh
git clone https://github.com/Lacidobo/citylife-crm-vizsgaremek.git
cd citylife-crm-vizsgaremek
pnpm install
pnpm --filter @crm/api exec wrangler types   # a Worker típusai

pnpm db:migrate   # helyi adatbázis létrehozása (összes migráció)
pnpm db:seed      # bemutató adatok (3 munkatárs, 5 ügyfél)
pnpm dev          # web build + API a http://localhost:8787 címen
```

Belépés a böngészőben (csak helyi, szintetikus módban működik):

| Felhasználó     | Szerep        | Belépési link                                             |
| --------------- | ------------- | --------------------------------------------------------- |
| Szilágyi László | admin, vezető | http://localhost:8787/auth/dev-login?user=szilagyi-laszlo |
| Kiss Anna       | értékesítő    | http://localhost:8787/auth/dev-login?user=kiss-anna       |
| Tóth Nóra       | értékesítő    | http://localhost:8787/auth/dev-login?user=toth-nora       |

Frontend-fejlesztéshez gyors újratöltéssel: `pnpm --filter @crm/web dev` (Vite, a `/api` kéréseket
a 8787-es portra továbbítja), mellette külön terminálban fusson a `pnpm dev`.

## Tesztelés

```sh
pnpm lint        # Biome
pnpm typecheck   # TypeScript minden csomagban
pnpm test        # összes automata teszt
```

Kb. **1070 automata teszt** három szinten:

- `packages/domain/test`: egységtesztek a tiszta üzleti logikára (dátumok, telefonszámok, névnapok,
  párosítás, PDF-szöveg). A `*.parity.test.ts` fájlok a régi rendszer viselkedésével vetik össze az
  új implementációt.
- `apps/api/test`: integrációs tesztek az API végpontjaira, valódi (memóriabeli) D1 adatbázissal,
  jogosultsági és hibaágakkal.
- `apps/web/src/**/*.test.tsx`: komponens- és felülettesztek (Testing Library, jsdom).

A GitHub Actions minden pushnál és pull requestnél lefuttatja a teljes ellenőrzést
(`.github/workflows/ci.yml`).

## Projektszerkezet

```
apps/
  api/        Hono API + Cloudflare Worker (útvonalak, szolgáltatások, middleware, ütemezett feladatok)
  web/        React SPA (oldalak, komponensek, API-kliens, stílusok)
packages/
  db/         Drizzle séma, SQL-migrációk, bemutató seed
  domain/     tiszta üzleti logika (keretrendszer-független, jól tesztelhető)
  shared/     közös Zod-sémák, szerepkörök, környezeti változók
docs/         felhasználói és fejlesztői dokumentáció, modul-specifikációk, üzembe helyezés
tools/        segédszkriptek (összehasonlító eszközök, adatkonverzió)
```

## Dokumentáció

- [Felhasználói dokumentáció](docs/FELHASZNALOI_DOKUMENTACIO.md): a program használata, szerepkörök,
  fő munkafolyamatok.
- [Fejlesztői dokumentáció](docs/FEJLESZTOI_DOKUMENTACIO.md): architektúra, adatbázis, API, biztonság,
  tesztelési stratégia.
- [Üzembe helyezés](docs/DEPLOY.md): Cloudflare-erőforrások, titkok, migráció, deploy.
- [Modul-specifikációk](docs/spec/): a régi rendszerből kinyert viselkedés és a szándékos eltérések.

## Licenc

Oktatási célú vizsgaremek. A „City Life” név és logó a tulajdonosáé.
