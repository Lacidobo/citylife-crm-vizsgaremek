# Saját ügyféltörténeti bejegyzések szerkesztése

A kézzel írt bejegyzés mellett a szerzőnek ceruzaikon jelenik meg. A szöveg előtöltve szerkeszthető, Mentés és Mégse gombbal. Mentési hiba vagy másik eszköz miatti ütközés esetén a piszkozat megmarad. A mentés után az eredeti dátum továbbra is látszik, mellette a szerkesztés ideje. Az idővonal sorrendje nem változik.

A meglévő `/api/crm` végpont `edit_note` művelete először ugyanazt az ügyfél-hozzáférési ellenőrzést végzi, mint az eddigi műveletek. A bejegyzés az adott ügyfélhez kell tartozzon, `actor_id` értékének egyeznie kell a bejelentkezett felhasználó azonosítójával, eredete pedig `manual` kell legyen. Adminisztrátori vagy teljes irodai láthatóság nem ad felmentést. Ügyfélátadás után a szerző csak akkor szerkeszthet, ha továbbra is hozzáfér az ügyfélhez.

A mentés kizárólag a `body` és `edited_at` mezőt módosítja. A szerző, `created_at`, ügyfél, típus és párosítás változatlan. Nem állít új utánkövetést és nem módosít ügyfélstátuszt. Az eredeti szöveg és szerkesztési idő alapján atomikus feltételes UPDATE védi a másik eszközön elvégzett módosítást; ütközéskor 409 a válasz.

## Migráció

A `0013_editable_customer_history.sql` két mezőt ad a meglévő táblához:

- `origin`: alapból `system`, a kézzel írt szöveghez szerveroldalon `manual`.
- `edited_at`: alapból üres, szerkesztéskor szerveroldali ISO időpont.

A meglévő `kind='note'` bejegyzések kézi eredetet kapnak, kivéve az ismert, automatikus `E-mail-ajánlat elküldve.` kezdetű naplókat. A többi korábbi rendszeresemény védett marad. Régi adatoknál nem volt külön eredetjelölés: a visszamenőleges besorolás az eddigi típusokra és az ismert generált ajánlatküldési szövegre épül; az ezzel a szó szerinti előtaggal kézzel írt régi jegyzet is konzervatívan védett marad.

Az új bejegyzéseknél az eredet nem kliensoldali jogosultsági jelző: a szerver határozza meg. A rendszer generálta szöveg védett, a `add_note` műveletben kifejezetten megadott szöveg és a lezáráskor kézzel írt megjegyzés szerkeszthető. Az automatikus ajánlatküldési napló alapértelmezetten védett marad.

A migráció élesítés előtt alkalmazandó. A meglévő szövegeket, dátumokat és azonosítókat nem változtatja. Az új táblamezők a régi szerverrel is kompatibilisek, így a migráció megelőzheti az új Worker telepítését.

## Manuális ellenőrzés

Saját régi és új kézi bejegyzés szerkesztése, mentése és megszakítása; az eredeti dátum és sorrend ellenőrzése. Más felhasználó jegyzete és automatikus esemény mellett ne legyen ceruza, és közvetlen API-kéréssel se legyen módosítható. Két eszközön ugyanazt a jegyzetet megnyitva az elavult mentés adjon ütközést, a beírt szöveg maradjon meg. Ellenőrizendő az ügyfélátadás utáni hozzáférés, a mobilos textarea és gombok, valamint a régi ajánlatküldési naplók védelme.
