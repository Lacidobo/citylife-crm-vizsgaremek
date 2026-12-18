# Felhasználói dokumentáció

Ez a leírás a City Life CRM napi használatát mutatja be az iroda munkatársainak. A képernyőkön szereplő
nevek és adatok a bemutató adatbázisból valók, mind kitaláltak.

## 1. A program célja

A City Life CRM egy ingatlaniroda közös ügyfélnyilvántartása. Az értékesítők itt rögzítik a beérkező
érdeklődőket és az eladó ügyfeleket, itt vezetik az egyeztetések előzményeit, és innen készítik az
ajánlatokat és a megtekintési nyilatkozatokat. A rendszer emlékeztet a határidőkre, a vezetőnek pedig
áttekintést ad a csapat munkájáról.

## 2. Rendszerkövetelmények

![Mobil nézet](images/mobil.png)

- Asztali gépen bármely friss böngésző (Chrome, Edge, Firefox, Safari).
- Telefonon a felület mobilra optimalizált, és a kezdőképernyőre telepíthető (PWA).
- Az aláíráshoz érintőképernyő vagy egér szükséges.

## 3. Belépés és szerepkörök

Élesben a munkatárs a céges Google-fiókjával lép be (Cloudflare Access). Csak az a fiók jut be, amelyet
az adminisztrátor felvett a munkatársak közé. A helyi bemutatón a README-ben szereplő belépési linkek
használhatók.

| Szerepkör                | Jogosultság                                                                  |
| ------------------------ | ---------------------------------------------------------------------------- |
| Értékesítő (`sales`)     | A saját és a vele megosztott ügyfeleit látja és szerkeszti.                  |
| Adminisztrátor (`admin`) | Munkatársakat és beállításokat kezel.                                        |
| Vezető (mindent láthat)  | A teljes ügyfélkört látja, felelőst cserélhet, aktivitási kimutatásokat lát. |

## 4. A felület felépítése

![Irányítópult](images/dashboard.png)

A bal oldali (mobilon alsó) menü főbb pontjai:

- **Kezdőlap:** a mai teendők, esedékes és lejárt utánkövetések, friss értesítések.
- **Ügyfelek:** az ügyféllista keresővel és szűrőkkel; innen nyílik az ügyfél kartonja.
- **Feladatok:** saját és csapatfeladatok határidő szerint.
- **Naptár:** havi és heti nézet a feladatokkal, megtekintésekkel és irodafoglalásokkal.
- **Irodafoglalás:** tárgyalók foglalása.
- **Projektek:** új építésű lakásprojektek és a hozzájuk tartozó érdeklődők.
- **Partnerek:** külső szakemberek (ügyvéd, energetikus, értékbecslő…) elérhetőségei.
- **Dokumentumok:** az elkészült megtekintési nyilatkozatok és ajánlatok.
- **Értesítések:** az alkalmazás üzenetei (új ügyfél, meghívó, határidő).
- **Beállítások:** saját profil, értesítési beállítások, naptárbeállítások.
- **Admin / Audit:** csak adminisztrátornak és vezetőnek.

## 5. Fő munkafolyamatok

### 5.1 Új ügyfél felvétele

1. **Ügyfelek → Új ügyfél.**
2. Válaszd ki, hogy vevő (vásárolni/bérelni szeretne) vagy eladó ügyfélről van szó.
3. Add meg a nevet és legalább egy elérhetőséget (telefon vagy e-mail). A telefonszámot a rendszer
   egységes formára alakítja (`+36…`).
4. Vevőnél töltsd ki a keresési feltételeket: település, városrész, ártartomány, alapterület,
   szobaszám, kötelező és elvárt jellemzők (pl. lift, erkély).
5. Mentéskor a rendszer figyelmeztet, ha azonos telefonszámú vagy e-mail-című ügyfél már létezik.

### 5.2 Az ügyfél kartonja

![Ügyfélkarton](images/ugyfel-karton.png)

- **Állapot:** _Nyitott → Megtekintés → Utánkövetés → Lezárt._ Lezáráskor okot kell választani
  (pl. „Tőlünk vásárolt”, „Mástól vásárolt”).
- **Következő teendő:** dátum (és időpont) a megjegyzéssel. A lejárt teendők pirossal jelennek meg a
  kezdőlapon. Hétvégére és ünnepnapra eső határidőt a rendszer a következő munkanapra teszi.
- **Előzmények:** jegyzetek az egyeztetésekről. A saját jegyzet utólag szerkeszthető, a változás
  naplózódik.
- **Megosztás:** az ügyfél egy másik munkatárssal is megosztható; a kontaktadatok mindkét kartonon
  szinkronban maradnak.
- **Mentés a telefonba:** a kapcsolat vCard-formátumban letölthető.

### 5.3 Ingatlan ajánlása

1. A kartonon a **Párosított ingatlanok** résznél a rendszer a keresési feltételek alapján listázza a
   megfelelő ingatlanokat.
2. Jelöld ki a küldendő ingatlanokat, majd válaszd az **Ajánlat küldése** gombot.
3. Az ajánlat PDF-ként előnézhető, és e-mailben küldhető. A küldés bekerül az előzmények közé.

### 5.4 Megtekintési nyilatkozat

1. A kartonon a **Nyilatkozatok és okiratok** résznél indíts új **Megtekintési nyilatkozatot**. Közreműködőként alapból a belépett munkatárs
   szerepel.
2. Add hozzá a megtekintett ingatlanokat. A hirdetés előnézete automatikusan rögzül.
3. Az ügyfél a képernyőn aláírja a dokumentumot.
4. Véglegesítés után a PDF a **Dokumentumok** közé kerül, és már nem módosítható. Ha a szolgáltató
   adatai közben változtak, a rendszer új előnézetet és új aláírást kér.

### 5.5 Feladatok és naptár

![Naptár](images/naptar.png)

- A feladat lehet saját vagy egy kollégához rendelt, határidővel és opcionálisan időponttal.
- A naptárban egy kattintással új tétel vehető fel. Bármelyik esemény hozzáadható a Google- vagy
  Apple-naptárhoz.

### 5.6 Irodafoglalás

1. **Irodafoglalás → Új foglalás:** terem, időpont, téma és résztvevők.
2. A rendszer nem enged ütköző foglalást ugyanarra a teremre.
3. A meghívottak értesítést kapnak, és elfogadhatják vagy elutasíthatják a meghívást.

### 5.7 Értesítések

Az értesítések a fejléc csengő ikonjánál és az **Értesítések** oldalon jelennek meg. Ha a
**Beállításokban** engedélyezed a push értesítést, a böngésző akkor is jelez, amikor a CRM nincs
megnyitva.

## 6. Adminisztráció

- **Munkatársak:** új munkatárs felvétele, szerepkör, aktív vagy inaktív állapot, láthatósági és
  felelőscsere-jog, hivatalos telefonszám, feladó e-mail-cím, szolgáltatói (EV/Kft.) adatok a
  nyilatkozathoz.
- **Funkciókapcsolók:** egyes modulok be- és kikapcsolása munkatársanként.
- **Audit:** belépések és aktivitás munkatársanként és naponként.

## 7. Gyakori hibaüzenetek

| Üzenet                                              | Jelentés, teendő                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------- |
| „Igazolt belépés szükséges.”                        | Lejárt a munkamenet: lépj be újra.                                        |
| „Ehhez a CRM rendszerhez nincs aktív hozzáférésed…” | A fiókod nincs felvéve, vagy inaktív. Fordulj az adminisztrátorhoz.       |
| „Eltérő eredetű módosítás nem engedélyezett.”       | Biztonsági védelem (CSRF): frissítsd az oldalt.                           |
| „A helyszín erre az időszakra már foglalt.”         | A terem az adott időpontban foglalt: válassz másik időpontot vagy termet. |
