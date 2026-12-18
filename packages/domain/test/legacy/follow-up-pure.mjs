function a(e) {
  const t = e.trim().replace(/[\s().-]/g, ``);
  return t.startsWith(`00`)
    ? `+${t.slice(2)}`
    : t.startsWith(`06`) && t.length >= 10
      ? `+36${t.slice(2)}`
      : t.startsWith(`36`) && !t.startsWith(`+`)
        ? `+${t}`
        : t;
}
var s = `Europe/Budapest`;
function c(e) {
  const t = e instanceof Date ? new Date(e.getTime()) : new Date(e);
  if (Number.isNaN(t.getTime())) throw RangeError(`Érvénytelen utánkövetési eseménydátum.`);
  return t;
}
function l(e) {
  const t = new Intl.DateTimeFormat(`en-CA`, {
      timeZone: s,
      year: `numeric`,
      month: `2-digit`,
      day: `2-digit`,
    }).formatToParts(c(e)),
    n = (e) => Number(t.find((t) => t.type === e)?.value);
  return { year: n(`year`), month: n(`month`), day: n(`day`) };
}
function u(e = new Date()) {
  const { year: t, month: n, day: r } = l(e),
    i = new Date(Date.UTC(t, n - 1, r + 7));
  return `${i.getUTCFullYear()}-${String(i.getUTCMonth() + 1).padStart(2, `0`)}-${String(i.getUTCDate()).padStart(2, `0`)}`;
}
function d(e, t = new Date()) {
  return e?.trim() || u(t);
}

export { a as dedupePhone, d as followUpOrDefault, u as defaultFollowUpDate };
