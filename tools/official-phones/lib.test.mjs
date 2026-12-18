import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSql,
  formatHungarianPhone,
  isValidOfficialPhone,
  legacyOfficialPhones,
  parsePhoneRows,
  sqlString,
} from "./lib.mjs";

test("hazai mobilszám egységes formára", () => {
  assert.equal(formatHungarianPhone("06 70 123 4567"), "+36 70 123 4567");
  assert.equal(formatHungarianPhone("+36301234567"), "+36 30 123 4567");
  assert.equal(formatHungarianPhone("36-20-123-4567"), "+36 20 123 4567");
  assert.equal(formatHungarianPhone("+44 20 7946 0958"), "+44 20 7946 0958"); // külföldi: változatlan
});

test("érvényesség: 8–15 számjegy, elválasztók megengedettek", () => {
  assert.equal(isValidOfficialPhone("+36 30 123 4567"), true);
  assert.equal(isValidOfficialPhone("(06) 52-123-456"), true);
  assert.equal(isValidOfficialPhone("123"), false);
  assert.equal(isValidOfficialPhone("telefon"), false);
});

test("CSV: érvényes és hibás sorok külön, megjegyzés és üres sor kihagyva", () => {
  const { valid, invalid } = parsePhoneRows(
    ["# fejléc", "", "anna;06301234567", "nora,+36 20 111 2222", "hibas;12", "csakazonosito"].join(
      "\n",
    ),
  );
  assert.deepEqual(valid, [
    { key: "anna", phone: "+36 30 123 4567" },
    { key: "nora", phone: "+36 20 111 2222" },
  ]);
  assert.deepEqual(
    invalid.map((p) => p.line),
    [5, 6],
  );
});

test("SQL: alapból csak az üres mezőt tölti, felülíráskor mindent; idézőjel védett", () => {
  const rows = [{ key: "O'Brien", phone: "+36 30 123 4567" }];
  const safe = buildSql(rows);
  assert.match(
    safe,
    /WHERE \(LOWER\(id\) = 'o''brien' OR LOWER\(email\) = 'o''brien'\) AND TRIM\(official_phone\) = ''/,
  );
  const forced = buildSql(rows, { overwrite: true });
  assert.doesNotMatch(forced, /TRIM\(official_phone\)/);
  assert.equal(sqlString("a'b"), "'a''b'");
});

test("a régi forrásból a két kódba írt szám olvasható ki", () => {
  const source = `const SZILAGYI_LASZLO_OFFICIAL_CONTACT = {
  email: "a@city-life.hu",
  phone: "+36 70 000 0001",
} as const;
const SZILAGYI_LASZLO_JR_CONTACT = {
  email: "b@example.test",
  phone: "+36 70 000 0002",
} as const;`;
  assert.deepEqual(legacyOfficialPhones(source), [
    { key: "szilagyi-laszlo", phone: "+36 70 000 0001" },
    { key: "szilagyi-laszlo-jr", phone: "+36 70 000 0002" },
  ]);
  assert.deepEqual(legacyOfficialPhones("üres"), []);
});
