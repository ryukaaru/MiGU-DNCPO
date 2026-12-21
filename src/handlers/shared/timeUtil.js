// Time helpers for party start times and reminders.
//
// A party's start time is stored as a plain UTC timestamp (ms). People type a
// date and an hour in their SERVER's time zone (set with /config timezone or
// the /setup wizard), and these helpers turn that into the timestamp and back.
// Everything uses Intl, so no extra packages are needed.

const DEFAULT_TIMEZONE = "Asia/Jakarta";

// Shown in the /setup wizard and as /config timezone suggestions.
const TIMEZONE_PRESETS = [
  { label: "WIB — Jakarta, Bangkok (UTC+7)", value: "Asia/Jakarta" },
  { label: "WITA — Makassar, Bali (UTC+8)", value: "Asia/Makassar" },
  { label: "WIT — Jayapura (UTC+9)", value: "Asia/Jayapura" },
  { label: "Singapore, Kuala Lumpur, Manila (UTC+8)", value: "Asia/Singapore" },
  { label: "Japan, Korea (UTC+9)", value: "Asia/Tokyo" },
  { label: "UTC", value: "UTC" },
];

// Short names people actually type.
const TIMEZONE_ALIASES = {
  wib: "Asia/Jakarta",
  wita: "Asia/Makassar",
  wit: "Asia/Jayapura",
  sgt: "Asia/Singapore",
  "gmt+8": "Asia/Singapore",
  "utc+8": "Asia/Singapore",
  myt: "Asia/Kuala_Lumpur",
  pht: "Asia/Manila",
  ict: "Asia/Bangkok",
  jst: "Asia/Tokyo",
  kst: "Asia/Seoul",
  gmt: "UTC",
  utc: "UTC",
};

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch (err) {
    return false;
  }
}

// "wib" / "Asia/Jakarta" / "asia/jakarta" -> "Asia/Jakarta", or null.
function resolveTimeZone(input) {
  if (!input) return null;
  const trimmed = String(input).trim();
  const alias = TIMEZONE_ALIASES[trimmed.toLowerCase()];
  if (alias) return alias;
  if (isValidTimeZone(trimmed)) return new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).resolvedOptions().timeZone;
  return null;
}

function allTimeZones() {
  try {
    if (typeof Intl.supportedValuesOf === "function") return Intl.supportedValuesOf("timeZone");
  } catch (err) {
    // fall through
  }
  return TIMEZONE_PRESETS.map((p) => p.value);
}

// ---------------------------------------------------------------------------
// Converting between a wall-clock time in a zone and a UTC timestamp
// ---------------------------------------------------------------------------

const formatters = new Map();
function zoneFormatter(tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

// { year, month (1-12), day, hour, minute } of a timestamp as seen in `tz`.
function partsInZone(ms, tz) {
  const out = {};
  for (const p of zoneFormatter(tz).formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  if (out.hour === 24) out.hour = 0;
  return { year: out.year, month: out.month, day: out.day, hour: out.hour, minute: out.minute, second: out.second };
}

// How far `tz` is ahead of UTC at that instant, in ms.
function zoneOffsetMs(ms, tz) {
  const p = partsInZone(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

// Wall-clock time in `tz` -> UTC timestamp (ms). Runs twice so a daylight
// saving change between the guess and the answer is still handled.
function zonedToUtcMs({ year, month, day, hour, minute }, tz) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let ms = guess - zoneOffsetMs(guess, tz);
  ms = guess - zoneOffsetMs(ms, tz);
  return ms;
}

const pad = (n) => String(n).padStart(2, "0");

// "20/12/2026" and "20:00" as seen in `tz` (used to pre-fill the edit form).
function dateInputValue(ms, tz) {
  const p = partsInZone(ms, tz);
  return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}
function hourInputValue(ms, tz) {
  const p = partsInZone(ms, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

// ---------------------------------------------------------------------------
// Parsing what people type
// ---------------------------------------------------------------------------

function isRealDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

// Day-first dates. Returns { year, month, day, explicitYear } or null.
//   today / hari ini, tomorrow / besok, lusa
//   20/12   20/12/2026   20-12-26   20.12.2026   2026-12-20
function parseDateInput(raw, tz, now = Date.now()) {
  if (raw == null) return null;
  const str = String(raw).trim().toLowerCase();
  if (!str) return null;

  const today = partsInZone(now, tz);
  const shift = (days) => {
    const p = partsInZone(now + days * 86_400_000, tz);
    return { year: p.year, month: p.month, day: p.day, explicitYear: true };
  };
  if (str === "today" || str === "hari ini" || str === "hariini") return shift(0);
  if (str === "tomorrow" || str === "besok") return shift(1);
  if (str === "lusa" || str === "day after tomorrow") return shift(2);

  let m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isRealDate(year, month, day) ? { year, month, day, explicitYear: true } : null;
  }
  m = str.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = today.year;
  const explicitYear = m[3] !== undefined;
  if (explicitYear) {
    year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  } else if (isRealDate(year, month, day)) {
    // No year typed: a date that already passed this year means next year.
    const typed = Date.UTC(year, month - 1, day);
    const todayStart = Date.UTC(today.year, today.month - 1, today.day);
    if (typed < todayStart) year += 1;
  }
  return isRealDate(year, month, day) ? { year, month, day, explicitYear } : null;
}

// "20:00", "20.00", "8pm", "8:30 PM", "20" -> { hour, minute } or null.
function parseTimeInput(raw) {
  if (raw == null) return null;
  const str = String(raw).trim().toLowerCase().replace(/\s+/g, "");
  const m = str.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)?$/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] !== undefined ? Number(m[2]) : 0;
  if (minute > 59) return null;
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    if (m[3] === "pm" && hour < 12) hour += 12;
    if (m[3] === "am" && hour === 12) hour = 0;
  }
  if (hour > 23) return null;
  return { hour, minute };
}

// Combines the typed date and hour into a start timestamp.
//   both given      -> that moment
//   only hour       -> the next time that hour happens (today, or tomorrow)
//   only date       -> error "needHour"
//   neither         -> { ok: true, startAt: null }   (no scheduled time)
// Errors: badDate, badHour, needHour, past.
function resolveStart({ dateRaw, hourRaw, tz, now = Date.now() }) {
  const hasDate = dateRaw != null && String(dateRaw).trim() !== "";
  const hasHour = hourRaw != null && String(hourRaw).trim() !== "";
  if (!hasDate && !hasHour) return { ok: true, startAt: null };

  let time = null;
  if (hasHour) {
    time = parseTimeInput(hourRaw);
    if (!time) return { ok: false, error: "badHour" };
  }
  if (hasDate && !hasHour) return { ok: false, error: "needHour" };

  let date;
  if (hasDate) {
    date = parseDateInput(dateRaw, tz, now);
    if (!date) return { ok: false, error: "badDate" };
  } else {
    const today = partsInZone(now, tz);
    date = { year: today.year, month: today.month, day: today.day };
    if (zonedToUtcMs({ ...date, ...time }, tz) <= now) {
      const next = partsInZone(now + 86_400_000, tz);
      date = { year: next.year, month: next.month, day: next.day };
    }
  }

  const startAt = zonedToUtcMs({ year: date.year, month: date.month, day: date.day, hour: time.hour, minute: time.minute }, tz);
  if (startAt <= now) return { ok: false, error: "past" };
  return { ok: true, startAt };
}

// ---------------------------------------------------------------------------
// Reminders: "how long before the party starts"
// ---------------------------------------------------------------------------

const MIN_REMINDER_MINUTES = 1;
const MAX_REMINDER_MINUTES = 14 * 24 * 60;
const MAX_REMINDERS = 8;

// The quick-pick choices in the reminder menu (minutes before the start).
const REMINDER_PRESETS = [1440, 720, 120, 30, 5];

// Used when a server hasn't chosen its own default.
const FALLBACK_REMINDERS = [30, 5];

const UNIT_MINUTES = {
  d: 1440, day: 1440, days: 1440, hari: 1440,
  h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, jam: 60,
  m: 1, min: 1, mins: 1, minute: 1, minutes: 1, menit: 1, mnt: 1,
};

// "1d, 12h, 2h 30m, 45m" -> [1440, 720, 150, 45] sorted from longest to
// shortest, without duplicates. Returns null if anything can't be read or a
// value is out of range. An empty string means "no reminders" -> [].
function parseReminderList(raw) {
  if (raw == null) return [];
  const text = String(raw).trim().toLowerCase();
  if (!text) return [];
  const out = new Set();
  for (const chunk of text.split(/[,;\n]+/)) {
    const part = chunk.trim();
    if (!part) continue;
    // One entry may combine units: "2h30m", "1d 12h".
    const pieces = part.match(/\d+(?:[.,]\d+)?\s*[a-z]+/g);
    if (!pieces || pieces.join("").replace(/\s+/g, "") !== part.replace(/\s+/g, "")) return null;
    let minutes = 0;
    for (const piece of pieces) {
      const m = piece.match(/^(\d+(?:[.,]\d+)?)\s*([a-z]+)$/);
      const unit = UNIT_MINUTES[m[2]];
      if (!unit) return null;
      minutes += Math.round(Number(m[1].replace(",", ".")) * unit);
    }
    if (minutes < MIN_REMINDER_MINUTES || minutes > MAX_REMINDER_MINUTES) return null;
    out.add(minutes);
  }
  if (out.size > MAX_REMINDERS) return null;
  return [...out].sort((a, b) => b - a);
}

// 1440 -> "1d", 90 -> "1h30m", 5 -> "5m"
function formatOffset(minutes) {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return `${d ? `${d}d` : ""}${h ? `${h}h` : ""}${m ? `${m}m` : ""}` || "0m";
}

const formatOffsets = (list) => (list && list.length ? list.map(formatOffset).join(", ") : "—");

// Offsets whose moment has already passed when a start time is set (or
// changed). They are marked "sent" up front so a party created 1 hour before
// the run doesn't immediately fire its "1 day before" reminder.
function alreadyPastOffsets(startAt, reminders, now = Date.now()) {
  return (reminders ?? []).filter((minutes) => startAt - minutes * 60_000 <= now);
}

// Which message explains each resolveStart() error.
const SCHEDULE_ERROR_KEYS = {
  badDate: "party.create.badDate",
  badHour: "party.create.badHour",
  needHour: "party.create.needHour",
  past: "party.create.pastTime",
};

// How a party's time is shown: a Discord timestamp when it has a real start
// time (each person sees it in their own zone), otherwise the typed text.
function displayTime(party, style = "F") {
  if (party.startAt) return `<t:${Math.floor(party.startAt / 1000)}:${style}> (<t:${Math.floor(party.startAt / 1000)}:R>)`;
  return party.time || null;
}

module.exports = {
  DEFAULT_TIMEZONE,
  TIMEZONE_PRESETS,
  REMINDER_PRESETS,
  FALLBACK_REMINDERS,
  MAX_REMINDERS,
  isValidTimeZone,
  resolveTimeZone,
  allTimeZones,
  partsInZone,
  zonedToUtcMs,
  dateInputValue,
  hourInputValue,
  parseDateInput,
  parseTimeInput,
  resolveStart,
  parseReminderList,
  formatOffset,
  formatOffsets,
  alreadyPastOffsets,
  displayTime,
  SCHEDULE_ERROR_KEYS,
};
