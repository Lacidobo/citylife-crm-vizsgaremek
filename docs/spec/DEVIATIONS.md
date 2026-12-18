# Szándékos eltérések a régi rendszertől

Minden eltérés itt szerepel indoklással. Ami nincs itt, annak viselkedés-azonosnak kell lennie
(paritás-tesztek: `packages/domain/test/*.parity.test.ts`, `apps/api/test/search-cache.parity.test.ts`).

## Hitelesítés

- **Régi:** Access JWT → `CRM_TEST_EMAIL_MAP` (e-mail → azonosító) → _kódba égetett_ 6 felhasználó (`qm`) →
  szintetikus `oai-authenticated-user-*` fejlécek → `crm_users` keresés e-mail szerint.
- **Új:** Access JWT → `crm_users.email` (aktív sor). Az extra címek (pl. egy ember két e-mailje) a
  `CRM_EMAIL_ALIASES` változóban vannak (e-mail → felhasználó-azonosító). A felhasználók forrása kizárólag az adatbázis.
- A kulcskészletet (`/cdn-cgi/access/certs`) 10 percig memóriában tartjuk (a régi minden kérésnél letöltötte).
- A régi `/` útvonal külön "login" oldalát és a `get-identity` élő-ellenőrzést a frontend fázisban pótoljuk.

## Teljesítmény (`GET /api/crm`)

- **Régi:** az összes lead (500), párosítás (1000), jegyzet (2000), átadás (500) letöltése, majd memóriabeli szűrés;
  öt külön adatbázis-hívás.
- **Új:** a láthatóság SQL-ben szűr, a kapcsolódó sorok a _látható_ leadekhez tartoznak, egy D1 batch-körút.
- Következmény: a korlátok (500/1000/2000/500) a látható halmazra vonatkoznak. Régen egy nem-admin felhasználó
  kevesebb saját sort kaphatott, ha a többiek újabb sorai kitöltötték a korlátot; ez javul.

## Kapuk

- A módosító kérések azonos eredet-ellenőrzése (`Origin`, `Sec-Fetch-Site`) megmaradt, minden `/api/*` útvonalra.
- A `/api/notifications/wake` és `/daily` külső hívása tiltott marad (ütemezés belső lesz).

## Függőben (még nincs portolva)

- Firecrawl-szünetvédelem: megvan (`services/firecrawl-guard.ts`), de a régi éles Worker kódja nem volt a
  forrásban, ezért a szabály a leírás alapján készült: ha a letöltés a 200 kredites tartalék alá vinné az
  egyenleget, 6 órás szünet indul (alatta nincs Firecrawl-hívás); a szünet után csak legalább 1000 kreditnél
  indul újra, különben meghosszabbodik. A hirdetés-előnézet is ezt és a havi oldalkeretet használja.
- Duplikáció-felülbíráló felhasználó: a beállított vezető (`CRM_BOSS_ID`), nem kódba írt azonosító; az átadási
  hibaüzenetek nem neveznek meg személyeket.

## Felhasználók és hivatalos telefonszám

- A munkatársak hivatalos kapcsolattartói telefonszáma (ajánlati PDF) a kódból az adatbázisba került:
  `crm_users.official_phone` (0001 migráció). A számokat az üzemeltető tölti fel; nem kerülnek a repóba.
  Ha egy felelősnek nincs száma, az ajánlat 409-et ad (mint régen).
- A Munkatársak-felület szövegei "ChatGPT-fiók" helyett "Google-fiók" e-mail-címet kérnek (a belépés Google/Access).
- Az Orient lakások kezdeti feltöltése (régen az első olvasáskor, kódból) nem része az API-nak; az élő adatbázis
  tartalmazza őket, új környezetben külön seed-szkript viszi be.
- A `/api/notifications/wake` és `/daily` külső végpontok nem készülnek el (a régi kapu amúgy is tiltotta);
  a reggeli lista belső cron-belépő lesz.

## Dokumentumok (megtekintési nyilatkozat, foglaló okirat)

- **Adatvesztés javítva:** a régi kód az R2-be felülírhatóan írt (`put`), ezért azonos dokumentumazonosítónál a második
  kísérlet felülírta az első PDF-jét, a hibás kísérlet visszagörgetése pedig _törölte_ azt. Az új kód csak új kulcsra
  ír (`onlyIf: etagDoesNotMatch *`), és csak a saját maga létrehozta objektumokat görgeti vissza.
- Az egyediségi hiba felismerése a Drizzle által becsomagolt hibaok (`cause`) láncán is megy.
- A megosztás-naplózás hibás e-mail-címre 400-at ad (régen 500).
- A PDF-ek bájtra azonosak a régiekkel (paritás-teszt), a hiba-üzenetek is.

## Üzleti hirdetői keresés

- **Funkciókapcsoló:** a régi kód egyetlen felhasználót (`szilagyi-laszlo`) kódba égetve engedett, és a ChatGPT-azonosítót is
  összevetette. Az új a `CRM_FEATURE_FLAGS` változó `business_advertiser_search` kapcsolóját használja
  (`{"enabled": true, "userIds": ["..."]}`), hibás konfigurációnál tilt (fail-closed).
- A futásnapló (`crm_business_advertiser_search_runs`) és a kreditvédelem (200 kredit tartalék, 31 napos keret) változatlan.

## Megtekintés-SMS, ügyfél-naptár, névnapok, ütemezés

- **Reggeli feladatlista:** a régi wrapper-kód szándékosan nem aktiválta ("the previously unscheduled all-user morning
  digest"): a `* * * * *` cron mellett az eredeti ág soha nem futott. Ez tehát _nem hiba_ volt. Az új rendszerben külön
  cron kifejezés (`0 6,7 * * *`) kezeli, a `CRM_MORNING_DIGEST` kapcsolóval (alapból `false`), és csak budapesti 8 órakor fut.
- Az SMS-emlékeztető értesítések szűrése (a funkcióhoz nem hozzáférő nem látja) a `notifications` végpontba került,
  nem külön köztes rétegbe; a funkciókapcsoló a `CRM_FEATURE_FLAGS` `viewing_sms_reminders` kulcsa.
- Az SQL-ek és az állapotgép szó szerint a régiek; differenciális teszt futtatja a régi és az új szolgáltatást
  ugyanazon a forgatókönyvön, és a válaszokat + a végső táblaállapotot hasonlítja.
- A névnap-adatbázis (MIT, Belső Dániel / froccsos/nevnapok-json) fejléce megmaradt a `nameday-data.ts`-ben.

## Oracle-összehasonlítás (HTTP, 60 lépés)

58/60 lépés azonos a régi Workerrel. A 2 eltérés mindkettő az `/api/admin/users` `updatedAt` mezője, ami a
ChatGPT-kötés mellékhatása (az első belépéskor frissíti az időbélyeget); az újban nincs ilyen kötés.

## Fresh Meat

- **Szó szerinti SQL, differenciális teszt:** a szolgáltatás a régi SQL-t használja; a teszt ugyanazt a 50+ lépéses
  forgatókönyvet futtatja a régi és az új szolgáltatáson, és a válaszokat + 12 tábla végállapotát hasonlítja.
- **Hivatalos telefonszám:** az ajánlati PDF kapcsolattartó-telefonszáma a kódból a `crm_users.official_phone` oszlopba
  került (az üzemeltető tölti fel, a repóban nincs). Számnélkül 409 + `CONTACT_PHONE_UNCONFIGURED`, mint régen.
- **Ajánlati e-mail:** az ügyfélnek szóló PDF-en csak `@city-life.hu` cím szerepel, mint régen. A régi, két munkatárshoz
  kódba írt tartalék címek és számok nem kerültek át (személyes adat), így más cím esetén az e-mail sor elmarad.
- **Ajánlati ár kerekítése:** a milliós egységben megadott irányár az ajánlaton egész forintra kerekül. A régi kód
  nyers szorzatot formázott, ezért pl. 64,9 millió esetén `64 900 000,0000001 Ft` jelent meg. A megjelenített összeg
  azonos, a lebegőpontos maradék nem.
- **Vevői védőréteg** (`middleware/buyer-guard.ts`): a régi köztes réteg minden keresési/párosítási/igény-módosítási
  `/api/crm` műveletet és a fantom-illesztést ellenőrzi (látható ügyfél + aktív vevői szerepkör), a Fresh Meat
  kapcsolójától függetlenül. Ez adta a korábbi 4 oracle-eltérés 2 hibaágát; a viselkedés most azonos.
- **Nem portolt, szándékosan:** a minifikált kliens-bundle foltozása (`patchNativeLeadBridge`, `versionNativeClient`),
  a beágyazott HTML/JS/CSS eszközök kiszolgálása és a `/fresh-meat` átirányítás. Az újraépített felület natívan tartalmazza.
- A "főnök" azonosító (`szilagyi-laszlo`) a `BOSS_ID` konstansban van (a `boss-only` értesítési módhoz); konfigurálhatóvá
  tétele a felület-fázisban, a beállítások áttekintésekor.
- **Hozzáférés kijelöléssel:** az admin felületen kijelölt felhasználó a „Kollégák is használhatják” (`colleagueAccess`)
  kapcsoló nélkül is eléri a Fresh Meatet. A régi rendszer ilyenkor csendben csak a vezetőt engedte, így a kijelölt
  munkatárs nem látta a menüpontot. A `colleagueAccess` már csak a `lead-owner` értesítési módot nyitja meg.

## Audit (aktivitás-, belépés- és tevékenységmérés)

- **Differenciális teszt:** a használat (munkamenet, szívverés, 30 mp-es maszkok, riportok), a belépési napló és a
  tevékenységnapló szolgáltatásai a régi SQL-lel futnak; a régi és az új ugyanazt a forgatókönyvet kapja, a válaszokat és
  5 tábla végállapotát hasonlítjuk (lapozással, CSV-vel, idegen eredettel, hibás válasszal is).
- **Konfigurálható főnök:** a riportokhoz hozzáférő felhasználó a `CRM_BOSS_ID` változóból jön (alapérték `szilagyi-laszlo`),
  nem a kódból. A Fresh Meat "boss-only" módja még a `BOSS_ID` konstanst használja (a felület-fázisban egységesítjük).
- **Megfigyelő köztes réteg:** a tevékenységnapló a régi módon a sikeres JSON-válaszból és az adatbázis tényleges
  állapotából következtet (nem a kérésből), ezért csak megtörtént műveletet jegyez. Hiba soha nem töri meg a kérést.
- **Sorrend:** a naplózás-kikapcsolt ("404") és a bejelentkezés ellenőrzése felcserélődött: bejelentkezés nélkül előbb
  401, a régi 404 helyett. A válasz tartalma a bejelentkezett felhasználóknál azonos.
- **Nem portolt:** a mérő kliens-szkriptek (`crm-usage-tracker.js`, menü), a riport HTML-töredék és az oldal-átirányítások.
  A kliens-protokoll (hello / szívverés / kijelentkezés, süti, hibakódok) a tesztekben rögzített; az új felület ezt valósítja meg.
- **`/api/property-offers`:** a régi napló figyeli, de az útvonal az telepített kódban nem található (az e-mail ajánlatküldés
  valószínűleg külön, még nem vizsgált modul); az `offer_sent` esemény logikája ezért átvéve és tesztelve, de a végpont nincs.

## Felület (web) és mérés

- **Dokumentumoldalak a böngészőben:** a megtekintési nyilatkozat és a foglaló okirat A4-es oldalait a felület
  rajzolja vászonra (1240×1754 px, JPEG), a szerver csak PDF-be csomagolja őket a meglévő végpontokon. A régi
  rendszer a szöveget is a kliensen tördelte; a szerveroldali PDF-író változatlan és bájtra azonos.
- **Foglaló okirat szövege:** a régi kliens okirat-sablonja (címek, 1–7. pont, tanúk, aláírások) és kétoldalas
  elrendezése szó szerint át van véve (`apps/web/src/lib/commitment-render.ts`), a betűméret-lépcsővel együtt.
  A mezők, a kétoldalas kényszer és a hiányzó adatok ellenőrzése a régi szabályokat követi.
- **Fresh Meat ajánlat:** az ajánlat adatait a szerver adja, a nyomtatást/PDF-mentést a böngésző nyomtatási
  felülete végzi (mint a régi kliensben); nincs külön szerveroldali ajánlat-PDF.
- **Használatmérés:** a felület `hello` → 15 másodperces szívverés → `logout` protokollt küld a
  `/api/crm-audit/usage` végpontra, a `crm_usage_session` sütivel. Az aktív idő a látható, fókuszált lap
  30 másodperces intervallumaiból számol; a lap elhagyásakor (`pagehide`) szívverés + kijelentkezés megy
  `sendBeacon`-nel. A mérés hibája nem akadályozza a CRM használatát.
- **Push:** a felület saját szolgáltatásmunkást (`/sw.js`) regisztrál a push-értesítésekhez; a feliratkozás
  a Beállítások oldalon történik. A régi rendszer beépített service workere helyett ez a minimális worker fut.

## Admin beállítások és napló

- **Dinamikus rendszerbeállítások:** a funkciókapcsolók, az aktivitásmérés, az e-mail aliasok, a reggeli lista,
  a push és a vezető (`CRM_BOSS_ID`) az admin felületről is állítható (`crm_app_settings`, 0002 migráció).
  A tárolt érték kérésenként felülírja a wrangler `vars` értékét; sor nélkül a `vars` az érvényes. Mentéskor az
  adott izolátum azonnal, a többi legfeljebb 15 másodperc múlva látja az új értéket. Az ütemezett futások is a
  tárolt beállítást használják.
- **Vezető:** a Fresh Meat hozzáférés és a `boss-only` értesítési mód is a `CRM_BOSS_ID`-t használja (a kódba
  égetett `szilagyi-laszlo` csak tartalék).
- **Felhasználók:** a hivatalos kapcsolattartói telefonszám, a „mindent lát” és az „átadhat” jog az admin
  felületről szerkeszthető.
- **Admin napló** (`crm_admin_events`): minden felhasználókezelési és beállítás-módosítás a régi és az új
  értékkel; a változás nélküli mentés nem kerül bele. A régi rendszerben ilyen napló nem volt.

## Ingatlanajánló e-mail (Gmail)

- **Útvonal:** `/api/property-offers` (GET előkészítés, POST küldés). A régi külön `/ajanlat-kuldes` oldal helyett a
  kliens az ügyfélkartonon nyíló ablakot használ; a kijelölés a párosított ingatlanok kártyáin történik.
- **Szolgáltatásfiók:** a régi kód a fiók nevét és a delegált kliensazonosítót a forrásba írta. Itt csak a
  `GOOGLE_SERVICE_ACCOUNT_JSON` titokból jön (`type: service_account`, `client_email`, `private_key`); a JWT kiadója a
  kulcsban lévő `client_email`. Kulcs nélkül a küldés 503-mal leáll, az előkészítés működik.
- **Feladó:** elsőként a munkatárs `crm_users.sender_email` mezője (0007 migráció),
  amelyet csak admin szerkeszthet az Adminisztráció → Munkatársak oldalon.
  Üres értéknél a korábbi `CRM_MAIL_SENDER_MAP`, majd a saját `@city-life.hu` CRM e-mail érvényes.
  A céges feladói cím a belépési címtől független, normalizált `@city-life.hu` cím;
  létrehozás és módosítás naplózott. A GET előkészítés és a POST küldés egyaránt ezt használja.
- **Aláírás telefonszáma:** a `crm_users.official_phone` oszlopból; a régi, névhez kötött kódba írt szám nem került át.
- **vCard-melléklet:** a régi kód egyetlen munkatársnak automatikus névjegykártyát csatolt (kódba írt azonosítóval és
  számmal). Ez nem került át; ha kell, felhasználói beállításként építhető be.
- **Változatlan szabályok:** 1–20 párosított ingatlan, csak https `ingatlan.com` link, minden link szerepeljen a
  szövegben, percenként egy és naponta legfeljebb 20 levél feladónként, azonos kérés-azonosító nem küld kétszer, a
  Gmail-hívás megkezdése után bizonytalan kimenetnél nincs automatikus újraküldés, a siker a lead idővonalára kerül.

## Fresh Meat fotófeltöltés

- **Méretkorlát:** a régi rendszer 2 MB-ot engedett fotónként, itt 5 MB (PNG, JPEG, WebP; ingatlanonként legfeljebb négy fotó,
  ez változatlan). A fantom ingatlanok képe már eddig is 8 MB-ig tölthető.

## City Life kínálat: képcímkék (2026-11-09)

A katalóguskártya adatainak kezdete a számmal induló ár + Ft sor, nem a nyitókép utáni első sor.
Az előtte álló, akár több és ismeretlen felirat nem része az ingatlan címének, árának vagy típusának.
Az ár és a típus külön soron is feldolgozható; ár nélküli kártya nem veszi át a következő kártya adatait.
A közös katalógus kulcsa `city-life-catalog-v2`: a v1 hibás eredménye nem használható párosításra.
Egy napnál frissebb v1 nyers kontextusból a kínálat újraértelmezhető új fizetős letöltés nélkül.
Az üzleti kereső saját hirdetésazonosítóihoz az új katalógust használja, átmenetileg a v1 URL-jeit is elfogadja.

## Ügyfél megszólítása (2026-11-09)

- `crm_leads.address_mode`: `formal` (Magázás) vagy `informal` (Tegezés), 0008 migráció.
  A meglévő ügyfelek és az értéket nem küldő régi kliensek alapértéke magázás.
- Új vevő és eladó űrlapján kétállású gomb; a karton fejlécében csak a mentett mód jelölése látszik.
  Utólag az Ügyfél adatai csempe Szerkesztés ablakában, a többi alapadattal együtt menthető.
  Az `update_customer_profile` ellenőrzi és naplózza a megszólítást; kihagyott értéknél megőrzi a korábbit.
- A `set_address_mode` művelet a karton meglévő hozzáférési szabályait követi, ellenőrzi az értéket,
  és az ügyfél idővonalán naplózza a változást. Más adatot vagy utánkövetést nem módosít.
- Az ajánlólevél, megtekintési SMS és névnapi köszöntés az aktuális megszólítást használja.
  A kézzel szerkeszthető ajánlólevél továbbra is ellenőrizhető a küldés előtt.
- A migrációt az API telepítése előtt kell alkalmazni; ezt az éles build meglévő parancsa végzi.

## Reggeli push és automatikus utánkövetés (2026-12-10)

- A reggeli összesítő szombaton és vasárnap nem készül el. Magyar ünnepnapon a feladatlista
  és a „Mai lendület” helyett egy rövid, alkalomhoz illő üdvözlet érkezik; hétvégére eső
  ünnepen is. A szokásos 8:00-s időzítés, reggeli push-beállítás és napi deduplikáció érvényes.
- A külön Fortune Cookie hétvégén és ünnepnapon kimarad. A többi eseményértesítés változatlan.
- Az automatikus utánkövetés +7 nap helyett a budapesti eseménynap utáni első hétfő–péntekre
  kerül, amely nem ünnepnap. A kézi dátum és a már mentett határidők változatlanok.
- Közös naptári szabály: fix magyar ünnepek, számított nagypéntek, húsvét és pünkösd.
  December 24. 2026-tól ünnepnap. Források: [Mt. 102. §](https://njt.hu/jogszabaly/2012-1-00-00),
  [2026. évi LXXII. törvény](https://njt.jog.gov.hu/jogszabaly/2026-72-00-00).
- Az áthelyezett munkarendet nem követjük: minden szombat kimarad, a nem ünnepi
  hétköznapokat nem hagyjuk ki automatikusan.

## Fortune Cookie (2026-11-10)

- A reggeli összesítő változatlanul 8:00-kor, munkatársanként egy értesítés (a feladat nélküli
  napok korábbi „Mai lendület” szövegei megmaradnak).
- Külön értesítés: `🍪 Fortune Cookie 🍪` cím, alatta a jóváhagyott 30 biztatás egyike.
  Budapesti idő szerint 8:30–9:00 között, munkatársanként eltérő percben érkezik.
- Hetente személyenként 2 vagy 3 kisorsolt hétfő–péntek; csak feladatos napokon.
  A reggel óta lezárt teendő is jogosít, ha szerepelt a napi összesítőben. A kihagyott napot nem pótolja.
- A heti sorsolás stabil, újraindítás nem sorsol újra; a személyenként kevert 30 munkanapos
  szövegciklus kerüli a közeli ismétlést. A meglévő perces cron végzi a küldést.
- Egyszeri indulási kivétel: 2026-11-10-én minden aktív munkatárs feladattól függetlenül kap
  Fortune Cookie-t, az azonosító szerinti sorrendben eltérő szöveggel (jelenleg 6 munkatárs).
- Az irodai Reggeli feladatlista kapcsoló mindkét küldést szabályozza. Adminnál a saját reggeli
  push-preferencia is számít. Pushhoz az eszközön engedélyezett, aktív feliratkozás kell.
- Napi `fortune:dátum:felhasználó` deduplikáció, párhuzamos futásoknál is egyszeri létrehozás.
  9:00 után nem küld késői pótlást. Éles tesztüzenetet a fejlesztés során kézzel nem küldünk;
  a mai kivételt az időzítő kezeli.

A 0009 migráció részleges egyedi indexet ad a Fortune Cookie napi deduplikációjához;
az automatikus éles telepítés a kódváltás előtt alkalmazza.

## Visszaigazoló SMS tördelése (2026-11-10)

A visszaigazoló SMS alapból hat sorból áll: megszólítás, visszaigazolás, időpont, helyszín,
„Üdvözlettel: értékesítő neve,”, majd „City Life Ingatlaniroda.”. A szöveges tartalom és a
tegezés/magázás szabálya megmarad; az emlékeztető sablonja nem változik.
A CRM szerkesztőjében a tördelés tovább módosítható.

## Megtekintési nyilatkozat: önálló szolgáltatók (2026-11-10)

- A munkatárs szerkesztésében külön szolgáltatói profil tárolja a jogi nevet, formát, székhelyet,
  adószámot, EV nyilvántartási számot, statisztikai számjelet, dátumokat és saját adatvédelmi URL-t.
- A 0010 migráció a felhasználó által megadott négy EV adatait (Szilágyiné Fekete Tünde Erzsébet,
  Szilágyi-Varga Anna, Fehér Anikó, Molnár Anikó) tölti be. Szilágyi Lászlóhoz a Példa Ingatlan Kft.
  tartozik. Az üres céges feladói címek a már konfigurált city-life-os aliasokkal egészülnek ki.
- A fejléc minden oldalon a kiválasztott szolgáltató jogi adatait mutatja. A közreműködő blokk sorrendje:
  szolgáltató, céges e-mail, hivatalos telefon. A nyilatkozat és az adatkezelési szöveg is személyes.
- Új dokumentumnál a belépett munkatárs a közreműködő; a BOSS más munkatárs kartonján annak felelősét
  kapja alapértelmezésként. Más aktív közreműködőt csak a mindent látó jogosultságú BOSS választhat; minden más munkatárs csak önmagát.
- A véglegesítés a szerver aktuális szolgáltatói adatait kéri vissza az előnézetből. Módosult adatnál új
  előnézet és aláírás szükséges. A végleges dokumentum külön pillanatképet tárol, a régi PDF-ek változatlanok.
- Hiányzó szolgáltatói profil esetén nincs Kft.-s alapérték. Hiányzó saját adatvédelmi URL-nél az előnézet
  tervezetet jelez, véglegesítés nem engedett. A négy EV név szerinti URL-jének beállítását a felhasználó jóváhagyta;
  Jr. később publikálja ezeket az oldalakat. Jr. hiányos, „Tesztprofil” státuszú szolgáltatói profilt kap:
  minden oldalon megjelölt előnézetet és piszkozatot készíthet, végleges nyilatkozatot nem.
- A hirdetés-előnézet a dokumentum előnézetéhez automatikusan rögzül. A kép és rögzítési időpont a
  piszkozat mellett R2-ben is megmarad, később az élő hirdetés nélkül visszatölthető és beágyazható.
  A képet csak a hozzá tartozó, engedélyezett dokumentumon keresztül lehet olvasni.

A 2026-11-11-én jóváhagyott adatvédelmi címek:
- https://city-life.hu/adatvedelem/szilagyine-fekete-tunde-erzsebet-ev/
- https://city-life.hu/adatvedelem/szilagyi-varga-anna-ev/
- https://city-life.hu/adatvedelem/feher-aniko-ev/
- https://city-life.hu/adatvedelem/molnar-aniko-ev/
