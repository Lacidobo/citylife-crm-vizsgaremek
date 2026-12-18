# Funkcióparitás a régi rendszerrel

Kiinduló forrás: a régi rendszer `fresh-meat-3` pillanatképe (v105). Az összevetés a régi felületek
(dialógusok, varázslók, modulok, a `cloudflare/*` kiegészítők) szövegei és logikája alapján készült.
A szándékos eltérések a [DEVIATIONS.md](DEVIATIONS.md)-ben vannak; itt csak a paritás állapota.

Jelölés: `[x]` kész · `[ ]` hiányzik · `[~]` részben / ellenőrizendő.

## Dokumentumok

- [x] Megtekintési nyilatkozat: ügyfél aláírása (kötelező 4. lépés, a PDF-be ágyazva)
- [x] Megtekintési nyilatkozat PDF: a régi rajzoló változatlanul (`apps/web/src/lib/statement-render.ts`)
- [x] Megtekintési nyilatkozat küldése: címzett megerősítése, PDF fájlként, e-mail-cím a vágólapra
- [x] Foglaló okirat: 8 lépéses varázsló, lépésenkénti ellenőrzés, előnézet a hetedik lépés után
- [x] Foglaló okirat: összeg betűvel, ütemek összege a vételárhoz képest, dátumválasztók
- [x] Foglaló okirat PDF megosztása fájlként
- [x] Ajánlati PDF: csak `@city-life.hu` e-mail
- [x] PDF-nézegető az alkalmazáson belül (iPhone, Főképernyőről indított app): a régi rendszer `iframe`-ben
  nyitotta, mert önálló módban az új lap nem nyílik meg megbízhatóan

## Párosítás és keresés

- [x] Közös keresőablak: bekapcsolt források párhuzamosan, 3 mp-es lekérdezés, 5 perc után „Folytatás”
- [x] Fantom kínálat ugyanabban az ablakban, figyelmeztetéssel és többes kijelöléssel
- [x] Már párosított találat jelölése, külön „Ellenőrzendő találatok” szekció
- [x] Nappali és hálószoba a kötelező feltételek között
- [x] Párosított ingatlan kártya: referens, azonosító, fantom adatlap, ajánlat PDF, szerkesztés
- [x] Párosítás szerkesztése (`MatchEditDialog`), státuszcímkék a régi szerint
- [x] Településválasztó a régi listával, alapértelmezett „Debrecen”
- [x] Keresés indítása az oldalsávból: a régi felületen ez csak útmutató volt („válassz ügyfelet, majd a
  kartonján indítsd”); az új kartonon és az üres kartonon is ott a „Keresés indítása” gomb
- [x] Fantom ingatlan párosítása ügyfélhez a fantom adatlapról (a régi „Ügyfélhez párosítás” blokk)
- [x] Fantom lista szűrői: település, városrész, típus, státusz, felelős (most csak szöveg, státusz, elavult)

## E-mail

- [x] Ingatlanajánló e-mail Gmailen (`/api/property-offers`), perc- és napi limit, ismétlés-védelem
- [ ] Éles bekötés: `GOOGLE_SERVICE_ACCOUNT_JSON` titok és `CRM_MAIL_SENDER_MAP` (üzemeltetési feladat)

## Értesítések és telepíthető alkalmazás

- [x] PWA manifest (`manifest.webmanifest`, ikonok, `display: standalone`). Enélkül iPhone-on a CRM nem tehető
  ki alkalmazásként a Főképernyőre, és iPhone-on a push értesítés csak így működik
- [x] iPhone-útmutató a push bekapcsolásánál („előbb tedd ki a Főképernyőre…”), és a figyelmeztetés, hogy
  újratelepítés után a push-t újra össze kell kapcsolni

## Megtekintés és SMS

- [x] Óraátállításkor kétszer előforduló időpont választója („nyári” vagy „téli” előfordulás). A szerver
  kéri (`occurrence`), a felület nem küldi, ezért évente egy órában a mentés hibát ad

## Űrlapok

- [x] Nem mentett módosítások megerősítése az új ügyfél űrlapon és az ügyfélkarton dialógusain (igény,
  profil, lezárás). A régi rendszerben mindegyiknél volt (`UnsavedChangesDialog`)

## Fresh Meat

- [x] Eltérő igényű vevők: a régi felület kapcsolóval rejtette őket, az új mindig mutatja az eltérést
- [x] Értesítések előnézete párosítás után („más kollégának nem küldünk”): ellenőrizendő, hogy az új felület
  megjeleníti-e

## Munkatársak

- [x] Keresés a munkatársak listájában (név, e-mail, azonosító; az Admin → Munkatársak oldalon már megvolt)

## Ügyfélkarton mint központ

- [x] Dokumentumok szakasz a kartonon: az ügyfél nyilatkozatai és foglaló okiratai PDF-fel, küldéssel, folytatással
- [x] Megtekintési nyilatkozat és foglaló okirat közvetlenül a kartonról (nem külön oldalról)
- [x] A foglaló okirat az ügyfélhez kötött (`crm_commitment_documents.lead_id`, `?leadId=` szűrés, láthatóság-ellenőrzés)
- [x] Automatikus kitöltés: az Átvevő az ügyfél neve és lakcíme; az ingatlan címe, alapterülete és a vételár
  (betűvel is) a párosításból; a nyilatkozat lakcíme és projektjei az ügyfélből és a párosításból
- [x] Párosításonként gyors gombok: Megtekintés (az ingatlannal és helyszínnel előtöltve), Nyilatkozat, Foglaló okirat
- [x] „Keresés indítása” / „Ingatlan hozzáadása” a régi nevekkel; üres kartonon külön Keresés indítása gomb
- [x] A „Folytatás” gomb a keresésben csak ott jelenik meg, ahol értelme van (nem véglegesen sikertelen forrásnál)
- [x] Fantom adatlapról és Fresh Meatből ügyfélhez párosítás (fantom: aktív ügyfél kiválasztása, mint a régi
  felületen; Fresh Meat: vevőigények összevetése és párosítás)

## Szerveroldali és minőségi feladatok

- [x] Firecrawl-szünetvédelem (`pauseUntil` + legalább 1000 kredit az újraindításhoz)
- [x] `/api/viewing-statements/previews` a közös kredit-őr és gyorsítótár mögé
- [x] Duplikátum-keresés: lapozva az összes ügyfélen (nincs 2000-es korlát); a normalizálás JS-ben marad, hogy
  az ékezet- és formátumfüggetlen egyezés változatlan legyen
- [x] A kódba írt `szilagyi-laszlo` azonosítók kivezetése beállításba (duplikáció-felülbírálás, főnök)
- [x] `as never` típuskényszerítések megszüntetése
- [ ] `routes/crm.ts` műveleteinek szétbontása (850 sor, egy `if` lánc): külön PR-t érdemel, az oracle-összevetéssel
