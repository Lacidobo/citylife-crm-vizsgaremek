import { describe, expect, it } from "vitest";
import * as nameday from "../src/nameday";
import calendar from "../src/nameday-data";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import legacyCalendar from "./legacy/nameday-data.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyNick from "./legacy/nameday-nicknames.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/nameday-service.mjs";

const names = [
  "Kiss Árpád",
  "Nagy Éva",
  "Dr. Szabó László",
  "Horváth Gabi",
  "Tóth Andi",
  "Kovács János-Péter",
  "Varga Orsi",
  "Szabó Zsuzsi",
  "Ifj. Molnár Sanyi",
  "Kiss-Nagy Katalin",
  "Özv. Farkas Istvánné",
  "",
  "Ismeretlen Név",
  "Pisti",
  "Kiss Pityu",
  "Kovács Marika",
  "Szűcs Jancsi",
  "László",
  "Boros Laci",
  "Teszt   Elek",
  "Kis Gabriella Anna",
  "Király Feri; Zoli",
  "Pap, Peti",
  "Tomi",
  "Kati Kati",
  "X",
  "Nagy Bence",
  "Lakatos Dávid",
];
const prefs: Record<string, unknown>[] = [
  {},
  { first_name: "Éva" },
  { first_name: "Laci" },
  { first_name: "Gabi" },
  { first_name: "Ismeretlen" },
  { month_day: "03-15" },
  { first_name: "Orsi", month_day: "12-24" },
  { enabled: 0 },
  { first_name: "  Katalin  " },
  { month_day: " 02-29 " },
];

describe("névnap: adatok és becenevek", () => {
  it("a naptár-adat azonos a régivel", () => {
    expect(calendar).toEqual(legacyCalendar);
    expect(Object.keys(calendar)).toHaveLength(12);
  });
  it("normalizeName / nicknameCandidates / resolveNickname / isNickname", () => {
    for (const v of [
      "Éva",
      "ÉVA",
      "Árvíztűrő",
      "  Laci ",
      "Gabi",
      "Orsika",
      "ismeretlen",
      "",
      null,
      undefined,
      5,
    ]) {
      sameOutcome(legacyNick.normalizeName, nameday.normalizeName, v);
      sameOutcome(legacyNick.nicknameCandidates, nameday.nicknameCandidates, v);
      sameOutcome(legacyNick.resolveNickname, nameday.resolveNickname, v as string);
      sameOutcome(legacyNick.isNickname, nameday.isNickname, v);
    }
    expect(nameday.NICKNAME_DEFINITIONS).toEqual(legacyNick.NICKNAME_DEFINITIONS);
  });
  it("validNameday: érvényes, szökőnap, hibás formátumok", () => {
    for (const v of [
      "01-01",
      "02-29",
      "02-30",
      "13-01",
      "00-10",
      "12-31",
      "1-1",
      "ab-cd",
      "",
      null,
      5,
      "2000-01-01",
    ])
      sameOutcome(legacy.validNameday, nameday.validNameday, v);
  });
});

describe("névnap: namedayInfo teljes mátrix", () => {
  it.each(names.map((n) => [n]))("%s", (name) => {
    for (const pref of prefs) sameOutcome(legacy.namedayInfo, nameday.namedayInfo, { name }, pref);
  });
  it("a mátrix nem csupa üres eredmény, és van ellenőrzést kérő eset", () => {
    const results = names.flatMap((name) => prefs.map((p) => nameday.namedayInfo({ name }, p)));
    expect(results.filter((r) => r.monthDay).length).toBeGreaterThan(40);
    expect(results.some((r) => r.reviewRequired)).toBe(true);
    expect(results.some((r) => r.manualOverride)).toBe(true);
    expect(nameday.namedayInfo({ name: "Horváth Gabi" }).reviewCandidates).toEqual([
      "Gábor",
      "Gabriella",
    ]);
  });
  it("greetingText és a nap névlistája", () => {
    for (const [n, v] of [
      ["Éva", "Szilágyi László"],
      ["Árpád", ""],
      ["X", undefined],
    ] as const)
      sameOutcome(legacy.greetingText, nameday.greetingText, n, v);
    expect(nameday.namesOfDay(1, 1)).toEqual(["Fruzsina"]);
    expect(nameday.namesOfDay(2, 30)).toEqual([]);
  });
});
