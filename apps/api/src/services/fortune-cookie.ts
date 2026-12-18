// A heti sorsolás és a napi időpont újraindításkor is azonos; nem igényel külön ütemezőt.
export const FORTUNE_LAUNCH_DATE = "2026-11-10";
export const FORTUNE_TITLE = "🍪 Fortune Cookie 🍪";
export const FORTUNE_QUOTES = [
  "Nem kell mindent egyszerre megoldanod. Kezdd az első jó beszélgetéssel.",
  "Új nap, új beszélgetések, új lehetőségek. Vágjunk bele!",
  "Egy figyelmes kérdés ma többet érhet, mint egy tökéletes ajánlat.",
  "Lehet, hogy a mai hívások között ott van egy új otthon történetének kezdete.",
  "Haladj a saját ritmusodban. A kisebb előrelépések is számítanak.",
  "Kávé, egy nagy levegő, és jöhet az első hívás!",
  "Nem kell mindenre rögtön választ tudnod. A figyelmed már önmagában sokat ad.",
  "Ma is segíthetsz valakinek közelebb kerülni ahhoz, amit keres.",
  "A bizalom apró dolgokból épül: egy visszahívásból, egy jó kérdésből, egy betartott ígéretből.",
  "Nézzük, milyen jó lehetőségeket tartogat a mai nap!",
  "Egy nehezebb beszélgetéshez is elég egy nyugodt, kedves kezdés.",
  "A következő hívásból még bármi jó kisülhet.",
  "Figyelj az emberre az igények mögött. Nem kell siettetned a bizalmat.",
  "Indulhat a nap! Egy ügyfél, egy beszélgetés, egy következő lépés.",
  "Nem minden eredmény látszik azonnal. Egy mai beszélgetés később is beérhet.",
  "Hozd a kíváncsiságodat: ma is hallhatsz valamit, ami új ajtót nyit.",
  "Ha sűrű a nap, tarts egy kis szünetet két beszélgetés között. Te is számítasz.",
  "Egy jó ötlet és egy jól időzített telefon ma remek páros lehet!",
  "Nem baj, ha változik a terv. Mindig megkeresheted a következő jó lépést.",
  "Ma is van esély egy olyan beszélgetésre, ami után mindketten mosolyogtok.",
  "A kedvesség nem kerül külön időbe, mégis sokáig emlékezhetnek rá.",
  "Kezdj azzal, akit ma a legjobb érzés lenne felhívni. A lendület jöhet utána.",
  "Nem minden hívásból lesz üzlet. Attól még lehet hasznos, emberi és értékes.",
  "Egy visszahívás, egy friss ajánlat, egy új találkozó — sokféleképpen lehet jó ez a nap.",
  "A mai feladatok mögött emberek és terveik vannak. Jó, hogy van, aki figyel rájuk.",
  "Van már mire építened: a tapasztalatodra, a figyelmedre és a kitartásodra.",
  "Ha valami ma nem sikerül, attól még a következő beszélgetés alakulhat jól.",
  "Jöhetnek a mai történetek! Kíváncsian várjuk, kinek miben tudsz segíteni.",
  "A nap végén annak is örülhetsz, amit egy kicsit előrébb mozdítottál.",
  "Legyen ma egy jó találkozásod, egy biztató válaszod vagy egy kellemes meglepetésed!",
] as const;

function hash(value: string): number {
  let result = 2166136261;
  for (const char of value) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  return result >>> 0;
}

function shuffled<T>(values: readonly T[], seed: string): T[] {
  const result = [...values];
  let state = hash(seed) || 1;
  for (let i = result.length - 1; i > 0; i--) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const j = (state >>> 0) % (i + 1);
    const value = result[i] as T;
    result[i] = result[j] as T;
    result[j] = value;
  }
  return result;
}

/** Budapest szerinti dátumot vár. minute: éjféltől eltelt helyi percek, 8:30–9:00. */
export function fortunePlan(date: string, userId: string, launchIndex = 0) {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 864e5);
  if (!Number.isFinite(day)) return null;
  const weekday = (((day + 3) % 7) + 7) % 7; // hétfő = 0
  const monday = day - weekday;
  const launch = date === FORTUNE_LAUNCH_DATE;
  if (!launch) {
    if (weekday > 4) return null;
    const seed = `${userId}:${monday}`;
    const count = 2 + (hash(`count:${seed}`) % 2);
    if (!shuffled([0, 1, 2, 3, 4], `days:${seed}`).slice(0, count).includes(weekday)) return null;
  }
  // A személyenként kevert lista 30 munkanapos ciklus: közel nem ismétlődik.
  // Az indulás napján az aktív munkatársak sorszáma garantálja az eltérő szöveget.
  const workday = Math.floor((monday - 4) / 7) * 5 + weekday;
  const rotation = shuffled(FORTUNE_QUOTES, `quotes:${userId}`);
  const launchDay = Math.floor(Date.parse(`${FORTUNE_LAUNCH_DATE}T00:00:00Z`) / 864e5);
  const launchWeekday = (((launchDay + 3) % 7) + 7) % 7;
  const launchWorkday = Math.floor((launchDay - launchWeekday - 4) / 7) * 5 + launchWeekday;
  const launchSlot = ((launchWorkday % rotation.length) + rotation.length) % rotation.length;
  const launchQuote = FORTUNE_QUOTES[
    launchIndex % FORTUNE_QUOTES.length
  ] as (typeof rotation)[number];
  const previousSlot = rotation.indexOf(launchQuote);
  rotation[previousSlot] = rotation[launchSlot] as (typeof rotation)[number];
  rotation[launchSlot] = launchQuote;
  const body = rotation[((workday % rotation.length) + rotation.length) % rotation.length];
  return {
    minute: 510 + (hash(`time:${date}:${userId}`) % 31),
    body: body as string,
  };
}
