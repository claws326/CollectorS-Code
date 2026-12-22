/** Data local (AAAA-MM-DD) no fuso informado. */
export function localDate(timeZone: string, at = new Date()) {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Diferença, em ms, entre o horário local do fuso e o UTC no instante dado. */
function timeZoneOffset(timeZone: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);

  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante da próxima meia-noite no fuso informado. */
export function nextMidnight(timeZone: string, at = new Date()) {
  const [year, month, day] = localDate(timeZone, at).split("-").map(Number);
  const midnightAsUtc = Date.UTC(year!, month! - 1, day! + 1);
  // Corrige pelo offset do fuso (duas passadas cobrem mudanças de horário de verão).
  let guess = midnightAsUtc - timeZoneOffset(timeZone, new Date(midnightAsUtc));
  guess = midnightAsUtc - timeZoneOffset(timeZone, new Date(guess));
  return new Date(guess);
}
