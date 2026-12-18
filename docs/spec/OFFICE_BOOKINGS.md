# Irodafoglalás

A Munkaterület csoportban, közvetlenül a Naptár alatt nyílik meg az `/irodafoglalas` oldal.
A meglévő CRM stílusait és naptárrácsát használja, heti, havi, napi és listanézettel.

- Kanapé (kék, nagy TV) és Tárgyaló (zöld, legfeljebb 5 fő). A két helyszín párhuzamosan foglalható.
- Csak ügyfélfogadás: saját foglalásnál kötelező szabad szöveges találkozótípus; ügyféladatok opcionálisak.
- Közös időpontnál meghívott kolléga, ügyfélnév és téma is kötelező. Telefonszám és e-mail opcionális.
- A szervező teljes neve áll elöl, utána a többi kolléga teljes neve, az ügyfél és a téma.
- Minden kedden 09:00–12:00 budapesti idő szerint CityLife heti meeting foglalja a Kanapét.
  A Tárgyaló ilyenkor is foglalható. Az ismétlődő blokkolás nem személyes kollégafoglalás.
- A kért és jóváhagyott időpontok listája alapból összecsukott, és a látható naptári időszakot követi.

## Visszajelzés és módosítás

Saját foglalás azonnal elfogadott. Közös foglalás a résztvevők elfogadásáig függőben foglalja
a helyszínt és a meghívottak idejét. Minden meghívott elfogadhat, elutasíthat vagy másik időszakot
javasolhat. Elutasításkor a teljes foglalás felszabadul; a szervező szerkesztéssel újraindíthatja az egyeztetést.
A javaslat önmagában nem foglal új időszakot: a szervező betölti szerkesztéshez és megerősíti.
Módosításkor minden meghívottnak újra el kell fogadnia az időpontot. A szervező és az admin
szerkeszthet vagy mondhat le, más nem. Minden művelet verzióellenőrzött.

## Saját CRM-naptár és külső naptár

A személyes CRM-naptár ugyanazt az élő foglalást olvassa a `/api/office-bookings?scope=mine` API-ról:
a szervezőnek rögzítéstől, meghívottnak saját elfogadásától látható. Nincs duplikált naptáresemény.
Lemondás, elutasítás és elfogadást törlő szerkesztés a következő adatfrissítéssel ott is érvényesül.
Az irodai naptár 30, a megnyitott foglalás 15 másodpercenként frissül, illetve fókuszba visszatéréskor.

Ha mindenki elfogadta a közös időpontot (saját foglalásnál azonnal), minden résztvevő menthet
Google Naptárba vagy Apple-kompatibilis ICS-ként. A szerver ehhez külön ellenőrzi a részvételt
és az elfogadott állapotot. Az ICS azonosítója foglalásonként stabil, verziószáma követi a módosításokat.
Az Apple/Google-mentés egyszeri export, nem naptár-előfizetés: a külső másolatot később külön
kell frissíteni. A külső cím: Téma – Ügyfél neve (név nélkül csak a téma). A leírásban a szervező és a többi
résztvevő teljes neve, valamint a megadott telefonszám és e-mail szerepel, tel:/mailto: hivatkozással.
A CRM belső naptári címkéje változatlan.

## Ütközésvédelem és adatok

A 0011 migráció létrehozza a `crm_office_bookings` táblát és két SQLite-triggert.
Az ütközésellenőrzés a foglalás írásával azonos adatbázis-műveletben történik, ezért két párhuzamos
kérés közül csak egy foglalhatja ugyanazt a helyszínt. Ugyanaz a kolléga két helyszínen sem lehet
egyszerre; ez a meghívottakra is érvényes. Közvetlenül egymás utáni időszakok engedélyezettek.
Az ellenőrzés az irodafoglalások közötti ütközésre vonatkozik, a külső Apple/Google-naptárt nem olvassa.
A budapesti időszámítást a meglévő domain-függvény kezeli, a kétértelmű őszi órához külön választás kell.
Egy foglalás egy napon belüli, legfeljebb 12 órás lehet.

A közös naptárat minden aktív CRM-kolléga láthatja. Az ügyfél telefonszámát, e-mailjét és az
időpontjavaslatokat csak a résztvevők és az admin kapják meg. Az érintettek a meglévő CRM-értesítési
rendszeren kapnak meghívást és változásjelzést.

## Telepítés és ellenőrzés

A 0011 migrációt az új API közzététele előtt kell alkalmazni. Új titok vagy Cloudflare-erőforrás nem kell.

Ellenőrzések: domain-tesztek a mezőkről, budapesti időszámításról, keddi blokkról, címképzésről
és személyes naptári jogosultságról; Worker API-tesztek párhuzamos foglalásra, helyszín- és személyütközésre,
elfogadásra, elutasításra, újraelfogadásra, javaslatra, jogosultságokra és ICS/Google-exportra.

## Érintés és külső naptár megnyitása

Az irodai heti, napi és havi nézet egyujjas vízszintes húzással lapozható. A függőleges görgetés és a kétujjas
nagyítás megmarad; a képernyő széléről indított rendszer-visszalépést nem vesszük át. Húzás után a szintetikus
kattintás nem indíthat foglalást.

Az export nem nyit üres köztes lapot és nem navigálja el a CRM dokumentumát. Aszinkron Google-előkészítés
után valódi kattintható megnyitási link jelenik meg; Apple ICS letöltésnél a CRM megmarad. Az ICS megnyitását
és importálását a böngésző és az operációs rendszer kezeli. A letöltés/megnyitás nem igazolja a külső mentést.
A valódi iOS rendszer-átadás fizikai készüléken külön ellenőrizendő.

Böngészős háttér: [window.open](https://developer.mozilla.org/en-US/docs/Web/API/Window/open),
[letöltési link](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/a),
[touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action).
