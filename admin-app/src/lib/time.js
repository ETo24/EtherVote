// Converts between <input type="datetime-local"> values interpreted in an IANA time zone and UTC.

function offsetMs(tz, utcMs) {
  const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2026-12-20T09:00" in time zone tz -> Date (UTC instant). */
export function zonedInputToDate(value, tz) {
  if (!value) return null;
  const [d, t] = value.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = (t || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  let ts = guess - offsetMs(tz, guess);
  ts = guess - offsetMs(tz, ts); // second pass handles DST boundaries
  return new Date(ts);
}

/** Date -> "YYYY-MM-DDTHH:mm" as seen in tz (for pre-filling inputs). */
export function dateToZonedInput(date, tz) {
  if (!date) return "";
  const dtf = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(dtf.formatToParts(new Date(date)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

export const toUnix = (date) => Math.floor(new Date(date).getTime() / 1000);

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function timeZones() {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC", "Asia/Kuala_Lumpur", "Asia/Singapore", "Europe/London", "America/New_York"];
  }
}
