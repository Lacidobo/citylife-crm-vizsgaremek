# Központi értesítések

Az értesítések a meglévő `crm_notifications` táblában maradnak. A megtekintés (`read_at`) és a rendezés (`resolved_at`) külön állapot. Az X csak az adott megnyitás popupját zárja; a harang és az intézendő lista megmarad. A meghívó `requires_response` jelzőjét egyszerű tudomásulvétellel nem lehet feloldani. Elfogadás/elutasítás továbbra is az irodafoglaló meglévő, verzióval védett felületein történik.

## Adatok és jogosultság

- A személyes naptár forrásai: saját ügyfél-utánkövetések, saját megtekintések, elfogadott irodafoglalások. Nincs külön eseménymásolat.
- A megtekintésekhez a meglévő funkciókapu, a felelős felhasználó és az ügyfél meglévő láthatósági jogosultsága is ellenőrzött. Admin sem kapja meg más személyes értesítéseit.
- Az örökölt `crm_tasks` tábla név alapú `assignee` mezőt tartalmaz, és nincs aktív CRM-feladatazonosító/API-integrációja. Ebből biztonságosan nem állapítható meg a tulajdonos, ezért nem hozunk létre névegyezés alapján személyes értesítéseket. A működő CRM naptári feladata az ügyfél `next_follow_up_at` mezője.
- A CRM jelenleg minden személyes naptárát Europe/Budapest szerint kezeli; az értesítések ehhez igazodnak, nyári/téli időszámításkor is. Felhasználónként választható naptári időzóna jelenleg nincs a termékben.
- A reggeli feladatlista összefoglalója nem növeli másodszor az egyedi utánkövetések intézendő számát. Az eredeti üzenet és push megmarad az előzményben.
- A forráskulcs és az egyedi részleges index párhuzamos lekéréseknél is megakadályozza a duplikációt. Tudomásul vett forrás nem nyílik újra minden lekéréskor. A foglalás szerkesztése új meghívást és elfogadási ciklust hoz létre.
- Az irodafoglalás értesítése D1 triggerrel, a mentéssel egy tranzakcióban készül. Pushhiba nem veszíti el a CRM-értesítést. Az elküldetlen, még aktuális értesítéseket a meglévő perces cron újrapróbálja.
- Az API csak a hitelesített felhasználó sorait olvassa/írja. A listázás és számlálás `private, no-store`. Az összesített szám a teljes intézendő listára vonatkozik; a rendezett előzmény lapozható.
- A naptári források terminális, törölt vagy módosult állapota a következő lekéréskor/cronnál rendezi a régi értesítést. A történet megmarad.

## Állapot és több eszköz

A halasztás `crm_notification_preferences.snoozed_until` mezőben, szerveridőből képzett 30 perces határidővel tárolódik. A kliens nem adhat tetszőleges időtartamot. Az intézendő szám halasztás alatt sem változik. A popup a tartós alkalmazáskeretben él, oldalváltás nem nyitja újra; új alkalmazásmegnyitás vagy a szerveren lejárt halasztás ismét megnyithatja.

A harang, popup és lista ugyanazt a React Query gyorsítótárat érvényteleníti. Másik eszköz változása legfeljebb 30 másodperc múlva, ablakfókusznál vagy pushkor frissül. A gyorsítótár felhasználóazonosítót tartalmaz, a szerver visszaadott felhasználóját is ellenőrzi. Kijelentkezéskor a böngésző push-feliratkozását megszüntetjük és a jelvényt töröljük. A service worker az aktuális szerveroldali fiókot és számot kérdezi le, ezért egy korábbi fiók sorban álló pushának személyes tartalmát nem jeleníti meg.

## Migráció és telepítési sorrend

A `0012_notification_center.sql` az API előtt szükséges. Meglévő sorokat nem töröl. Az örökölt irodai üzeneteket történetbe rendezi, majd az aktuális függő meghívókat visszatölti válaszigényes értesítésként. Új tábla, titok vagy Cloudflare-erőforrás nem szükséges. A migrációt ebben a fejlesztésben csak üres helyi/tesztadatbázison futtatjuk.

## Popup és arculat

Az eredeti `/city-life-logo.png` változatlan. A natív dialog biztosítja a fókuszcsapdát és a háttér inaktivitását; a lista görgethető, a lábléc elérhető marad, a max-magasság követi a VisualViewport változását és az iOS safe area értékeit. Nincs automatikus engedélykérés.

A felhasználó által átadott „City Life értesítések CRM modal.png” a jóváhagyott referencia. Ennek megfelelő a középre igazított eredeti logó, a piros harangos címblokk, a kék/arany/zöld eseményikonok, a sorok jobb felső állapotcímkéi, a kör alakú X és a két teljes szélességű gomb. A foglalás kezdő–záró időpontja, helyszíne és résztvevői a meglévő rekordból, aktuális résztvevői jogosultság ellenőrzése után kerülnek a válaszba; ezekhez nincs új migráció vagy eseménymásolat. Dátum alapú utánkövetéshez nem találunk ki órát.

## iOS és PWA korlátok

[WebKit: Badging for Home Screen Web Apps](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/): iOS/iPadOS 16.4-től a főképernyőre telepített webalkalmazás használhatja az API-t; a jelvény megjelenéséhez értesítési engedély kell. A felhasználó rendszerbeállításban külön is kikapcsolhatja a jelvényt, ez a preferencia nem kérdezhető le. A böngésző támogatását funkciófelismeréssel ellenőrizzük, a hibákat kezeljük. Nulla számnál törlés történik.

A push továbbra is látható rendszerértesítést jelenít meg. Csak jelvényt frissítő csendes pushra nem építünk. Amikor az alkalmazás zárva van, egy másik eszközön történt tudomásulvétel után az ikon frissítése a következő látható push vagy alkalmazásmegnyitás során garantálható; iOS-en nem garantálható folyamatos háttérszinkron. Offline/lejárt belépés esetén általános, ügyféladatot nem tartalmazó értesítés jelenik meg, a jelvény törlődik.

## Élesítés előtti manuális ellenőrzés

1. A jóváhagyott referencia és a változatlan logó vizuális összevetése.
2. Fizikai iPhone-on főképernyőre telepítés, engedély megadása és megtagadása, rendszerben kikapcsolt jelvény, nulla és nem nulla szám.
3. Hosszú listán görgetés, kis kijelző, elforgatás, nyitott billentyűzet, VoiceOver, Tab/Shift+Tab és Escape.
4. Két fiókkal és két eszközzel meghívás, részleges elfogadás, elutasítás, javaslat, módosítás és lemondás; halasztás és 30 perc letelte.
5. Kijelentkezés és másik felhasználó belépése; régi és offline sorban álló push; személyes tartalom ne szivárogjon át.
6. Működő VAPID-konfigurációval háttérben/zárt PWA-ban push, kattintás a megfelelő részletekre, SMS-emlékeztetők és a reggeli lista változatlan működése.

## Automatizált böngészős ellenőrzés

A `tools/notification-mobile.test.mjs` a tényleges React-felületet futtatja Chromium és WebKit motorral, 375×667 és 1280×800 képernyőn, szintetikus API-adatokkal. A képernyőbe illeszkedést, belső görgetést, láblécet, natív háttér-inaktivitást, billentyűzetfókuszt, bezárást és oldalváltást ellenőrzi. Ez nem fizikai iOS-rendszerteszt.

Izolált tesztfüggőséggel futtatható (a repó csomagjainak telepítése után):

```sh
npm install --prefix /tmp/citylife-browser playwright@1.56.1
node /tmp/citylife-browser/node_modules/playwright/cli.js install --with-deps chromium webkit
PLAYWRIGHT_MODULE=/tmp/citylife-browser/node_modules/playwright/index.mjs node tools/notification-mobile.test.mjs
```

A képernyőképek a `notification-browser-artifacts` könyvtárba kerülnek.

## Compact category summary (follow-up)

The startup popup is capped at 560 × 720 CSS pixels, with smaller type and an unchanged original logo. It lists nonempty categories instead of individual notifications: meeting invitations, today's customer tasks, overdue tasks, viewings/SMS actions, office booking changes, and other CRM notifications. Server-side grouped counts cover the entire inbox, including entries beyond the 100-item page. Selecting a category opens `/ertesitesek?category=…` with server-side filtering and pagination. Reading a summary does not resolve tasks or answer invitations.

Fortune cookies, test pushes and daily summaries stay in notification history and retain unread/read behavior, but do not count as actionable work in the popup, bell or PWA badge. They have no acknowledgment button or “intézendő” status. The existing “✓✓ Mind olvasott” text and action remain.

Only the notification popup overrides the general mobile full-screen dialog rules. Its safe area rectangle follows VisualViewport resize/scroll, including keyboard changes; header and footer remain fixed while the middle scrolls. The bell panel's previous mobile negative right offset is overridden. No database migration is needed.

Before production: check the installed PWA on a physical iPhone (portrait, landscape, notch/safe areas, dynamic keyboard and large text), the bell panel on narrow screens, and category counts with real appointments and meeting responses. Browser WebKit emulation is a regression check, not a substitute for physical iOS verification. Existing iOS push/badging permission and background limits still apply.
