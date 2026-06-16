const MS_DAY = 24 * 60 * 60 * 1000;

function parseIsoDate(value) {
  if (!value) return null;

  const raw = String(value).slice(0, 10);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);

  return Number.isNaN(date.getTime()) ? null : date;
}

function toIsoDate(date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;

  return new Date(year, month - 1, day);
}

function getConfiguredHolidays() {
  return new Set(
    String(process.env.FERIADOS_CL_EXTRA || process.env.FERIADOS_EXTRA || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function getChileHolidaySet(year) {
  const holidays = new Set([
    `${year}-01-01`,
    `${year}-05-01`,
    `${year}-05-21`,
    `${year}-06-29`,
    `${year}-07-16`,
    `${year}-08-15`,
    `${year}-09-18`,
    `${year}-09-19`,
    `${year}-10-12`,
    `${year}-10-31`,
    `${year}-11-01`,
    `${year}-12-08`,
    `${year}-12-25`,
  ]);

  const easterSunday = getEasterSunday(year);
  holidays.add(toIsoDate(addDays(easterSunday, -2)));
  holidays.add(toIsoDate(addDays(easterSunday, -1)));

  for (const holiday of getConfiguredHolidays()) {
    if (holiday.startsWith(`${year}-`)) {
      holidays.add(holiday);
    }
  }

  return holidays;
}

function isWorkingDay(date) {
  const day = date.getDay();
  if (day === 0 || day === 6) return false;

  const holidays = getChileHolidaySet(date.getFullYear());
  return !holidays.has(toIsoDate(date));
}

function countWorkingDays(fechaInicio, fechaFin) {
  const start = parseIsoDate(fechaInicio);
  const end = parseIsoDate(fechaFin);

  if (!start || !end || start > end) return 0;

  let total = 0;
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    if (isWorkingDay(cursor)) total += 1;
  }

  return total;
}

module.exports = {
  addDays,
  countWorkingDays,
  getChileHolidaySet,
  isWorkingDay,
  toIsoDate,
};
