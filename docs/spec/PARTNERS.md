# Partnerek – technikai terv és jogosultsági modell

A partner önálló rekord a `crm_partners` táblában; nem lead és nem ügyfél. A közös rekord csak elérhetőséget, szakmai kategóriákat és címkéket tartalmaz. Privát alapállapot, a megosztást és alapadatokat kizárólag a rögzítő módosíthatja. A jogosultságok minden API-nál érvényesek, admin kivétel nélkül.

A személyes megjegyzést a `(partner_id,user_id)` kulcsú `crm_partner_private`, a történetet a `crm_partner_notes` tárolja. Ezek kizárólag a bejelentkezett felhasználóhoz kapcsolódnak. Megosztás visszavonása a többi felhasználó számára a teljes partnerkontextust elrejti, a korábbi személyes rekordokat nem törli; újbóli megosztáskor azok saját tulajdonosuknak elérhetők.

A meglévő `crm_tasks` és `crm_appointments` táblák partnerkapcsolatot és explicit tulajdonosazonosítót kapnak. Nem készül második feladat- vagy eseménytár. A korábban csak névvel rögzített, nem megbízhatóan azonosítható legacy tulajdonost nem találgatjuk; ezek a régi sorok változatlanul megmaradnak. Az eddigi aktív ügyfélfeladatok az ügyfél utánkövetései, ezeket a teendőfelületen a meglévő ügyfélkartonra vezető hivatkozással használjuk tovább.

A meglévő CalendarBoard kapja a személyes feladatokat és partnereseményeket. Dátumos feladat egész napos, időpontos esemény budapesti időben jelenik meg. A lila partnerjelölés eltér a meglévő arany ügyfél-, kék utánkövetés/kanapé- és zöld tárgyalójelöléstől. A korábbi eseménytípusok változatlanok.

Az értesítési központ meglévő reconciliation/cron/push útvonala kap új forrástípusokat. A feladat- és eseményértesítés csak a tulajdonosé. Visszavont megosztáskor az API már a következő cron előtt elrejti az értesítést, a feldolgozó pedig az elvégzett vagy módosult forrásokat rendezi; pusztán visszavont megosztás esetén az értesítés rejtve megmarad, újbóli megosztáskor a továbbra is esedékes tétel ismét hozzáférhető; már kikézbesített push nem vonható vissza a telefonról.

Külön GitHub-ág és PR, automatikus merge és élesítés nélkül. A 0014_partners.sql migráció új partneradatokat és a meglévő munka-/eseménytáblák új, visszafelé kompatibilis mezőit hozza létre.

## Ellenőrzések

- A domain-, frontend- és API-tesztek a keresést, az alapadatok és a megosztás tulajdonosi védelmét, két kolléga és az admin személyes adatainak elkülönítését, a történetszerkesztést, az optimista verziózást, a meglévő feladat-/eseménytáblák használatát és az értesítések deduplikálását ellenőrzik.
- A naptártesztek mind a négy nézetet, a lila jelölést, a partnerkartonra visszavezető linket és az éjfélen átnyúló eseményt is lefedik. A korábbi irodafoglaló- és ügyféltesztek megmaradnak.
- `python3 packages/db/test/partners_migration.py`: a migráció meglévő feladatot és eseményt tartalmazó adatbázison fut; az eredeti mezők megőrzését és az idegen kulcsokat is ellenőrzi. A normál CI része.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`: a repository szokásos ellenőrzései.
- `apps/web/e2e/partners.mjs`: helyi felület ellen futó Chromium/WebKit ellenőrzés, teljesen szintetikus API-val, éles adat és élesítés nélkül. A teszt könyvtára alapértelmezés szerint `/tmp/citylife-browser` (Playwright 1.56.1), felülírható a `PLAYWRIGHT_DIR` változóval. Build után a Vite preview fusson a `127.0.0.1:5173` címen; indítás: `node apps/web/e2e/partners.mjs`. A képek a `/tmp/partners-screenshots` mappába kerülnek.

## Működési részletek és korlátok

Az API felhasználónkénti válaszazonosítót ad; a frontend elutasítja az eltérő munkamenethez tartozó választ. A listák 15 másodpercenként és fókuszváltáskor frissülnek. A megosztás visszavonása a backendben azonnal tilt, a már letöltött felület a következő frissítéskor követi. Az optimista verzióellenőrzés megakadályozza, hogy két eszköz csendben felülírja egymás módosítását.

A naptár a meglévő CRM-hez igazodva `Europe/Budapest` időzónát használ. Az óraátállításkor kétszer előforduló időpontnál ki kell választani az első vagy második előfordulást. A partneresemény dátumos feladatként vagy időponthoz kötött eseményként kerül a meglévő naptárba; nem kerül az irodafoglaló közös foglalásai közé.

Nem változik a PWA/service worker. A már létező pushengedélyezési és iOS-korlátok érvényesek; a WebKit mobilméretű teszt nem helyettesíti a fizikai iPhone ellenőrzését. A már kézbesített push utólag nem vonható vissza. A név alapján nem egyértelmű legacy feladattulajdonosokat külön adatellenőrzés nélkül nem rendeljük hozzá felhasználóhoz.

## Manuális ellenőrzés élesítés előtt

1. Tesztadatbázison alkalmazd a `0014_partners.sql` migrációt az új API-verzió indítása előtt. A migrációt ez a PR nem futtatja éles környezetben.
2. Két külön fiókkal ellenőrizd: privát partner nem látható; megosztva a közös alapadatok láthatók, de a személyes megjegyzések, történetek, feladatok és események nem. A közös adatot csak a rögzítő szerkesztheti, admin sem kap személyes kivételt.
3. Vond vissza a megosztást: a másik fiók API-hozzáférése megszűnik, a feladatok, események és értesítések eltűnnek. Újramegosztáskor csak a saját korábbi munkatér tér vissza.
4. Ellenőrizd a partnerfeladatot a kartonon, a Saját feladatok oldalon, a napi teendők között, a naptárban és az értesítésekben. Teljesítéskor rendeződjön az értesítés. Hasonlóan próbáld ki a partneresemény módosítását és lemondását.
5. iPhone Safariban és telepített PWA-ban ellenőrizd a billentyűzetet, görgetést, űrlapmentést, fókuszt és a meglévő engedélyezett push/badge működést. Asztali nézetben és két eszközről is próbálj szerkeszteni.
6. Nyiss meg meglévő ügyfélkartont, szerkessz saját ügyféltörténeti bejegyzést, ellenőrizd a megtekintéseket, utánkövetéseket és irodafoglalásokat. A partner létrehozása ne hozzon létre ügyfelet.

## Feladatok pontos ideje és szerkesztés

A `0015_task_deadline_time.sql` migráció két opcionális mezőt ad a meglévő feladatokhoz: `due_time` (budapesti óra–perc) és `due_at` (UTC-időpont). A korábbi feladatok dátuma és személyes tulajdonosa megmarad; időpont nélkül továbbra is egész napos tételek. Az időpont megadható, módosítható és törölhető a feladat szerkesztőjében. A naptár az órához rendeli a pontos idejű feladatot, egyetlen jelöléssel. A rövid, 30 perces rácsjelölő láthatóságot biztosít, nem tárolt feladat-időtartam; a lista kizárólag a tényleges határidőt mutatja.

Az értesítés pontos határideje is UTC-időpont, de a lejárt/napi besorolás Budapest naptári napja szerint működik, éjfél körül is. A megosztási és személyes jogosultságok változatlanok. A saját feladat/esemény közvetlenül a naptári részletablakból is szerkeszthető. A partnertörténet meglévő szerkesztője jól látható Szerkesztés feliratot kapott; más bejegyzéséhez nem ad hozzáférést. A Partnerek menüpont és dashboardhivatkozás kézfogás ikont használ.
