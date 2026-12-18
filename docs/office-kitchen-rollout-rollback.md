# City Life CRM – Konyhás irodafoglaló: bevezetési és visszaállítási terv

## Hatókör

Csak az irodafoglalás új `kitchen`, `kitchen_project`, `kitchen_apartment` mezői, a feltételesen kötelező mezők, a lila „KONYHA” naptári megjelenés és a kézi ICS-export. Közvetlen Konyha CRM-kapcsolat nincs.

## Előkészítési kapu – ÉLESÍTÉS ELŐTT KÖTELEZŐ

1. Ellenőrizni a Cloudflare-fiók és az éles Worker/D1 hozzáférését. A GitHub Actions siker nem jelenti az éles D1 migráció sikerét.
2. Ellenőrizni az éles `d1_migrations` táblát és a `crm_office_bookings` aktuális oszlopait; a `0030_office_booking_kitchen.sql` ne ütközzön más migrációval, és a három új oszlop még ne létezzen.
3. Az éles foglalások számát és státuszmegoszlását feljegyezni, az adatbázis menthetőségét ellenőrizni.
4. Éles D1 SQL-export készítése hozzáférésvédett, Gitből kizárt helyre, a mentés visszaolvashatóságának ellenőrzésével. Személyes adatot nem szabad commitolni vagy nyilvános naplóba írni.
5. Elkülönített staging adatbázison a migrációt alkalmazni, meglévő (szintetikus) saját és közös foglalások megőrzését és az ütközésvédő triggerek működését ellenőrizni.
6. A felületen manuálisan ellenőrizni: normál/saját/közös foglalás; konyhás jelölő; öt kötelező mező; „Egyéb projekt”; szerkesztés; elfogadás/elutasítás; mobil nézet; konyhás szín a hét/hónap/lista nézetben; .ics letöltés és strukturált mezők; nem résztvevő hozzáférésének tiltása.
7. A CI összes ellenőrzésének sikeresnek kell lennie. A kézi tesztek eredményét rögzíteni kell.

## Élesítési figyelmeztetés

A `main` ágra történő merge a `docs/DEPLOY.md` szerint **automatikus Cloudflare Workers Builds élesítést** indít, és a deploy parancs előbb **az éles D1 migrációkat futtatja**. Ezért a PR-t a fenti kapu teljesüléséig TILOS merge-elni. PR merge = élesítés-kockázat.

## Visszaállítási terv

- Ha csak az új funkció hibás, a Worker korábbi, működő verzióját kell újra telepíteni (előzetesen rögzített verzió-azonosítóval), az új UI/API-változtatások nélkül.
- Az új D1 oszlopokat és adatokat **ne töröljük** az éles visszaállítás során: a hozzáadó migráció együtt tud élni a régi alkalmazással, és a visszafelé migrálás kockázatosabb.
- Ha a hibát adatbázis-migráció okozza, azonnal állítsuk meg a további telepítést/írást és végezzünk célzott diagnózist. A teljes éles D1 Time Travel visszaállítása csak külön, adatvesztést mérlegelő döntéssel történhet, mert az időközben keletkezett **összes más CRM-adatot** is visszavonhatja.
- A korábbi Worker verziójának azonosítóját, a backup azonosítóját, a telepítési időt és az ellenőrzési eredményeket egy kiadási naplóban rögzíteni kell.

## Bizonyíték / korlát

A PR CI-je automatizált kódellenőrzést, TypeScript-ellenőrzést, teszteket és buildet futtat. Nem helyettesíti az Access mögötti éles UI-ellenőrzést és az éles Cloudflare D1 jogosultságot. Staging teszt, éles mentés, D1-sémavizsgálat és telepítés külön, igazolható lépések.
