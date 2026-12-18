const definitions = {
  Orsi: ['Orsolya'],
  Orsika: ['Orsolya'],
  Sanyi: ['Sándor'],
  Jani: ['János'],
  Jancsi: ['János'],
  Pisti: ['István'],
  Pityu: ['István'],
  Józsi: ['József'],
  Laci: ['László'],
  Lackó: ['László'],
  Feri: ['Ferenc'],
  Zoli: ['Zoltán'],
  Peti: ['Péter'],
  Tomi: ['Tamás'],
  Zsuzsi: ['Zsuzsanna'],
  Kati: ['Katalin'],
  Marika: ['Mária'],
  Gabi: ['Gábor', 'Gabriella'],
  Andi: ['Andrea', 'András'],
};

export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('hu-HU')
    .trim();
}

const index = new Map(
  Object.entries(definitions).map(([nickname, officialNames]) => [
    normalizeName(nickname),
    Object.freeze([...officialNames]),
  ]),
);

export const NICKNAME_DEFINITIONS = Object.freeze(
  Object.fromEntries(
    Object.entries(definitions).map(([nickname, officialNames]) => [
      nickname,
      Object.freeze([...officialNames]),
    ]),
  ),
);

export function nicknameCandidates(value) {
  return index.get(normalizeName(value)) ?? [];
}

export function resolveNickname(value) {
  const officialNames = nicknameCandidates(value);
  if (!officialNames.length) return null;
  return { nickname: String(value).trim(), officialNames: [...officialNames], ambiguous: officialNames.length > 1 };
}

export function isNickname(value) {
  return nicknameCandidates(value).length > 0;
}
