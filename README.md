<div align="center">

<img src="docs/images/banner.svg" alt="City Life CRM – ingatlaniroda ügyfélkezelő" width="100%">

<h1>City Life CRM</h1>

<p><b>Ingatlaniroda ügyfélkezelő webalkalmazás</b><br>
ügyfelek · ingatlanpárosítás · aláírt nyilatkozatok · naptár · irodafoglalás · értesítések</p>

<p>
<a href="https://github.com/Lacidobo/citylife-crm-vizsgaremek/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Lacidobo/citylife-crm-vizsgaremek/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/Lacidobo/citylife-crm-vizsgaremek/releases"><img alt="Release" src="https://img.shields.io/github/v/release/Lacidobo/citylife-crm-vizsgaremek?color=d9a856&label=release"></a>
<img alt="Tesztek" src="https://img.shields.io/badge/tesztek-1068%20sikeres-2ea44f">
<a href="LICENSE"><img alt="Licenc" src="https://img.shields.io/badge/licenc-minden%20jog%20fenntartva-red"></a>
<img alt="Vizsgaremek" src="https://img.shields.io/badge/vizsgaremek-2026-d9a856">
</p>

<p>
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
<img alt="React" src="https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB">
<img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white">
<img alt="Hono" src="https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white">
<img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white">
<img alt="SQLite / D1" src="https://img.shields.io/badge/D1_(SQLite)-003B57?logo=sqlite&logoColor=white">
<img alt="Drizzle" src="https://img.shields.io/badge/Drizzle_ORM-C5F74F?logo=drizzle&logoColor=black">
<img alt="Vitest" src="https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white">
<img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white">
</p>

<p>
<a href="#-gyors-indítás"><b>Gyors indítás</b></a> ·
<a href="#-képernyőképek"><b>Képernyőképek</b></a> ·
<a href="#-architektúra"><b>Architektúra</b></a> ·
<a href="docs/FELHASZNALOI_DOKUMENTACIO.md"><b>Felhasználói dokumentáció</b></a> ·
<a href="docs/FEJLESZTOI_DOKUMENTACIO.md"><b>Fejlesztői dokumentáció</b></a>
</p>

</div>

---

> [!NOTE]
> **Szoftverfejlesztő és -tesztelő vizsgaremek.** A rendszer egy valódi, élesben használt
> ingatlaniroda-szoftver újraírása. A repóban szereplő **összes név, cím, telefonszám és e-mail-cím
> kitalált**, valódi ügyféladat nincs benne.

|                  |                                |
| ---------------- | ------------------------------ |
| 👤 **Vizsgázó**  | _kitöltendő_                   |
| 🎓 **Képzés**    | Szoftverfejlesztő és -tesztelő |
| 🏫 **Intézmény** | _kitöltendő_                   |
| 🧑‍🏫 **Konzulens** | _kitöltendő_                   |
| 📅 **Év**        | 2026                           |

## 📑 Tartalom

- [Miért készült?](#-miért-készült)
- [Fő funkciók](#-fő-funkciók)
- [Képernyőképek](#-képernyőképek)
- [Gyors indítás](#-gyors-indítás)
- [Architektúra](#-architektúra)
- [Adatmodell](#-adatmodell)
- [Biztonság](#-biztonság)
- [Tesztelés és minőség](#-tesztelés-és-minőség)
- [Projektszerkezet](#-projektszerkezet)
- [Parancsok](#-parancsok)
- [Ütemterv](#-ütemterv)
- [Dokumentáció](#-dokumentáció)
- [Közreműködés és licenc](#-közreműködés-és-licenc)

## 💡 Miért készült?

Egy ingatlanirodában az érdeklődők telefonon, weboldalon és hirdetési portálokon érkeznek, és
könnyen elvesznek a jegyzetfüzetek, táblázatok és üzenetek között. A **City Life CRM** egyetlen
közös felületre gyűjti az iroda munkáját:

- egyetlen ügyfél se maradjon visszahívás nélkül (határidők, lejárt teendők, értesítések);
- az értékesítő percek alatt találjon és küldjön megfelelő ingatlant;
- a megtekintési nyilatkozat papír nélkül, a helyszínen aláírva készüljön el;
- a vezető lássa, ki min dolgozik.

## ✨ Fő funkciók

<table>
<tr>
<td width="50%" valign="top">

### 👥 Ügyfélkezelés

Vevő és eladó ügyfelek, keresési feltételek, állapotgép
(_nyitott → megtekintés → utánkövetés → lezárt_), szerkeszthető előzmények,
duplikátumszűrés, ügyfélmegosztás kollégák között, névjegy (vCard) mentése.

</td>
<td width="50%" valign="top">

### 🏠 Ingatlanpárosítás és ajánlat

Keresési feltételek alapján ajánlott ingatlanok, kijelölés, ajánlat
PDF-ben és e-mailben, a küldés automatikusan az előzményekbe kerül.

</td>
</tr>
<tr>
<td valign="top">

### ✍️ Megtekintési nyilatkozat

Többoldalas, nyomdakész PDF, érintőképernyős ügyfél-aláírás, a hirdetés
előnézetének rögzítése, végleges példány archiválása (R2).

</td>
<td valign="top">

### 📅 Feladatok, naptár, irodafoglalás

Havi és heti naptár, munkanap-alapú határidők (hétvége és ünnep kihagyása),
Google- és Apple-naptár export, tárgyalófoglalás ütközésvizsgálattal és
meghívókkal.

</td>
</tr>
<tr>
<td valign="top">

### 🔔 Értesítési központ

Alkalmazáson belüli és Web Push értesítések (VAPID), napi összesítő,
megtekintési emlékeztetők ütemezett (cron) feladatokkal.

</td>
<td valign="top">

### 🛡️ Jogosultság és audit

`admin` és `sales` szerepkör, a vezető mindent lát, az értékesítő csak a
sajátját. Funkciókapcsolók, aktivitásmérés, belépési napló.

</td>
</tr>
<tr>
<td valign="top">

### 📱 Mobilra tervezve

Reszponzív felület, kezdőképernyőre telepíthető PWA, egy kattintásos
hívás és e-mail a kartonról.

</td>
<td valign="top">

### 🤝 Partnerek és projektek

Külső szakemberek (ügyvéd, energetikus, értékbecslő…) kategóriákkal,
új építésű lakásprojektek testreszabható oszlopokkal.

</td>
</tr>
</table>

## 📸 Képernyőképek

<div align="center">

**Irányítópult: a vezető a teljes iroda számait látja**

<img src="docs/images/dashboard.png" alt="Irányítópult" width="90%">

</div>

<table>
<tr>
<td width="50%"><b>Ügyféllista szűrőkkel</b><br><img src="docs/images/ugyfelek.png" alt="Ügyféllista"></td>
<td width="50%"><b>Ügyfélkarton: előzmények, következő lépés</b><br><img src="docs/images/ugyfel-karton.png" alt="Ügyfélkarton"></td>
</tr>
<tr>
<td><b>Heti naptár</b><br><img src="docs/images/naptar.png" alt="Naptár"></td>
<td><b>Csapat-összesítő</b><br><img src="docs/images/munkatarsak.png" alt="Munkatársak"></td>
</tr>
</table>

<div align="center">

**Mobilon: értesítések, kezdőlap, ügyfelek, karton**

<img src="docs/images/mobil.png" alt="Mobil nézet" width="90%">

</div>

## 🚀 Gyors indítás

> [!TIP]
> Cloudflare-fiók **nem** kell a helyi futtatáshoz: a Wrangler helyben szimulálja az adatbázist (D1)
> és a fájltárolót (R2).

**Előfeltételek:** Node.js 22+ és pnpm 10 (`corepack enable`).

```sh
git clone https://github.com/Lacidobo/citylife-crm-vizsgaremek.git
cd citylife-crm-vizsgaremek
pnpm install
pnpm --filter @crm/api exec wrangler types

pnpm db:migrate   # helyi adatbázis: mind a 21 migráció
pnpm db:seed      # bemutató adatok: 3 munkatárs, 10 ügyfél, feladatok, partnerek
pnpm dev          # http://localhost:8787
```

**Belépés egy kattintással** (csak helyben, szintetikus módban működik):

| Felhasználó        | Szerep        | Mit lát?               | Link                                                                 |
| ------------------ | ------------- | ---------------------- | -------------------------------------------------------------------- |
| 🧑‍💼 Szilágyi László | admin, vezető | a teljes irodát        | [belépés](http://localhost:8787/auth/dev-login?user=szilagyi-laszlo) |
| 👩 Kiss Anna       | értékesítő    | csak a saját ügyfeleit | [belépés](http://localhost:8787/auth/dev-login?user=kiss-anna)       |
| 👩 Tóth Nóra       | értékesítő    | csak a saját ügyfeleit | [belépés](http://localhost:8787/auth/dev-login?user=toth-nora)       |

<details>
<summary><b>Frontend-fejlesztés gyors újratöltéssel (Vite)</b></summary>

```sh
pnpm dev                       # 1. terminál: API a 8787-es porton
pnpm --filter @crm/web dev     # 2. terminál: Vite a 5173-as porton, /api → 8787
```

</details>

## 🏗️ Architektúra

```mermaid
flowchart TB
    U["👤 Böngésző / mobil<br/>React SPA · PWA"]
    A["🔐 Cloudflare Access<br/>Google-belépés, JWT"]
    subgraph W["☁️ Cloudflare Worker"]
        direction TB
        M["Middleware<br/>auth · CSRF · audit"]
        R["Hono útvonalak<br/>/api/*"]
        C["⏰ Cron<br/>emlékeztetők, összesítő"]
        S["Szolgáltatásréteg"]
        D["@crm/domain<br/>tiszta üzleti logika"]
        M --> R --> S
        C --> S
        S --> D
    end
    DB[("🗄️ D1 · SQLite")]
    R2[("📦 R2 · PDF, fotók")]
    P["🔔 Web Push"]

    U -->|HTTPS| A --> M
    S --> DB
    S --> R2
    S --> P
    P -.->|értesítés| U
```

**Kérés útja egy állapotváltásnál:**

```mermaid
sequenceDiagram
    autonumber
    actor É as Értékesítő
    participant SPA as React SPA
    participant W as Worker (Hono)
    participant Auth as Auth middleware
    participant Svc as Szolgáltatás
    participant DB as D1
    É->>SPA: „Megtekintés” állapot
    SPA->>W: POST /api/crm (JSON)
    W->>Auth: JWT ellenőrzés (aláírás, AUD, lejárat)
    Auth->>DB: aktív felhasználó?
    Auth-->>W: viewer (szerep, jogok)
    W->>Svc: bemenet validálva (Zod)
    Svc->>DB: jogosultság + UPDATE + napló
    Svc-->>SPA: 200 + friss adat
    SPA-->>É: frissült karton (TanStack Query)
```

## 🗃️ Adatmodell

A séma **62 táblából** áll, 21 verziózott SQL-migrációval. A fő entitások:

```mermaid
erDiagram
    CRM_USERS ||--o{ CRM_LEADS : "felelős"
    CRM_LEADS ||--o{ CRM_LEAD_NOTES : "előzmények"
    CRM_LEADS ||--o{ CRM_PROPERTY_MATCHES : "párosítás"
    CRM_LEADS ||--o{ CRM_VIEWING_STATEMENTS : "nyilatkozat"
    CRM_SHARED_CUSTOMERS ||--o{ CRM_LEADS : "megosztott kontakt"
    CRM_USERS ||--o{ CRM_TASKS : "feladat"
    CRM_PARTNERS ||--o{ CRM_TASKS : "partnerfeladat"
    CRM_USERS ||--o{ CRM_OFFICE_BOOKINGS : "szervező"
    CRM_USERS ||--o{ CRM_NOTIFICATIONS : "címzett"

    CRM_USERS {
        text id PK
        text name
        text email
        text role "admin | sales"
        int can_view_all
    }
    CRM_LEADS {
        int id PK
        text name
        text phone
        text status "open | viewing | follow_up | closed"
        text owner_id FK
        text next_follow_up_at
        text buyer_deal "buy | rent"
    }
    CRM_LEAD_NOTES {
        int id PK
        int lead_id FK
        text body
        text origin "manual | system"
    }
    CRM_PROPERTY_MATCHES {
        int id PK
        int lead_id FK
        text title
        text status
    }
    CRM_VIEWING_STATEMENTS {
        int id PK
        int lead_id FK
        text status
        text provider_snapshot_json
    }
    CRM_OFFICE_BOOKINGS {
        text id PK
        text room "sofa | meeting"
        text start_at
        text end_at
        text state
    }
```

> Az üzleti szabályok egy részét az adatbázis is kikényszeríti: `CHECK` feltételek, triggerek
> (például ütköző irodafoglalás tiltása, megosztott kontaktok szinkronja).

## 🔒 Biztonság

| Védelem            | Megvalósítás                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Hitelesítés        | Cloudflare Access JWT: aláírás (JWKS), kiállító, célközönség és lejárat ellenőrzése, elutasítás hibánál (fail-closed) |
| Jogosultság        | szerepkör és láthatóság minden lekérdezésnél; inaktív vagy ismeretlen fiókra 403                                      |
| CSRF               | módosító kérés csak azonos eredetről (`Origin`, `Sec-Fetch-Site`)                                                     |
| Bemenet            | Zod-sémák és saját validátorok a route-rétegben                                                                       |
| Titkok             | csak `wrangler secret`, a repóban csak a nevek (`.dev.vars.example`)                                                  |
| Fejlesztői belépés | csak `synthetic` módban **és** `localhost`-on, máshol 404                                                             |
| Személyes adat     | exportok és mentések `.gitignore`-ban, a repó adatai kitaláltak                                                       |

## 🧪 Tesztelés és minőség

<div align="center">

| Csomag            |  Tesztek | Típus                              |
| :---------------- | -------: | :--------------------------------- |
| `packages/domain` |  **456** | egység- és paritástesztek          |
| `apps/api`        |  **345** | integrációs tesztek valódi D1-gyel |
| `apps/web`        |  **267** | komponens- és felülettesztek       |
| **Összesen**      | **1068** | ✅ mind sikeres                    |

</div>

```sh
pnpm lint        # Biome: lint + formázás
pnpm typecheck   # TypeScript strict, minden csomag
pnpm test        # Vitest, mindhárom csomag
```

- **Paritástesztek:** az új implementáció ugyanarra a bemenetre ugyanazt adja, mint a régi rendszer
  kódja (`*.parity.test.ts`).
- **Valódi futtatókörnyezet:** az API-tesztek a `@cloudflare/vitest-plugin` segítségével Worker
  környezetben, migrált D1 adatbázison futnak.
- **CI:** a GitHub Actions minden pushnál lintet, típusellenőrzést, teszteket, buildet és migrációs
  próbákat futtat meglévő adatokon.

## 📁 Projektszerkezet

```
citylife-crm-vizsgaremek/
├── apps/
│   ├── api/                 # Hono API + Cloudflare Worker
│   │   ├── src/routes/      #   HTTP végpontok
│   │   ├── src/services/    #   üzleti műveletek, adatbázis
│   │   ├── src/middleware/  #   auth, CSRF, audit
│   │   └── test/            #   integrációs tesztek
│   └── web/                 # React 19 SPA
│       ├── src/pages/       #   oldalak (útvonalak)
│       ├── src/components/  #   újrahasznosítható elemek
│       └── src/lib/         #   felületi logika, PDF
├── packages/
│   ├── domain/              # tiszta üzleti logika (I/O nélkül)
│   ├── db/                  # Drizzle séma, migrációk, demo seed
│   └── shared/              # Zod-sémák, szerepkörök
├── docs/                    # dokumentáció, specifikációk, képek
└── .github/                 # CI, issue- és PR-sablonok
```

## ⌨️ Parancsok

| Parancs                     | Leírás                                                    |
| --------------------------- | --------------------------------------------------------- |
| `pnpm dev`                  | web build és API indítása helyben, szintetikus belépéssel |
| `pnpm db:migrate`           | migrációk futtatása a helyi adatbázison                   |
| `pnpm db:seed`              | bemutató adatok betöltése                                 |
| `pnpm lint` / `pnpm format` | lint és automatikus formázás                              |
| `pnpm typecheck`            | típusellenőrzés                                           |
| `pnpm test`                 | összes teszt                                              |
| `pnpm build`                | összes csomag buildje                                     |

## 🗺️ Ütemterv

- [x] Ügyfélkezelés, állapotgép, előzmények
- [x] Ingatlanpárosítás és PDF-ajánlat
- [x] Aláírt megtekintési nyilatkozat
- [x] Naptár, feladatok, irodafoglalás
- [x] Értesítési központ és Web Push
- [x] Audit, funkciókapcsolók, admin felület
- [x] Bemutató adatok és egykattintásos helyi belépés
- [ ] Végponttól végpontig tartó böngészős tesztek (Playwright) a fő folyamatokra
- [ ] OpenAPI-leírás a Zod-sémákból
- [ ] Többnyelvű felület

## 📚 Dokumentáció

| Dokumentum                                                        | Tartalom                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------- |
| 📘 [Felhasználói dokumentáció](docs/FELHASZNALOI_DOKUMENTACIO.md) | használat, szerepkörök, munkafolyamatok, hibaüzenetek |
| 📗 [Fejlesztői dokumentáció](docs/FEJLESZTOI_DOKUMENTACIO.md)     | architektúra, adatbázis, API, biztonság, tesztelés    |
| 🚀 [Üzembe helyezés](docs/DEPLOY.md)                              | Cloudflare-erőforrások, titkok, migráció, deploy      |
| 🧩 [Modul-specifikációk](docs/spec/)                              | a régi rendszer viselkedése és a szándékos eltérések  |
| 📝 [Változásnapló](CHANGELOG.md)                                  | verziók és változások                                 |

## 🤝 Közreműködés és licenc

Hibajelentést és javaslatot [issue](https://github.com/Lacidobo/citylife-crm-vizsgaremek/issues)
formájában lehet küldeni; a fejlesztési szabályok a [CONTRIBUTING.md](CONTRIBUTING.md)-ben vannak,
a biztonsági hibák bejelentése a [SECURITY.md](SECURITY.md) szerint történik.

**Minden jog fenntartva.** A forráskód nyilvánosan megtekinthető, de a szerző írásos engedélye nélkül
nem másolható, nem módosítható és nem használható fel. Részletek: [LICENSE](LICENSE). A „City Life” név
és logó a tulajdonosáé.

<div align="center">
<sub>Készült szoftverfejlesztő és -tesztelő vizsgaremekként · 2026</sub>
</div>
