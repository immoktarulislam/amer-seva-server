/**
 * Timezone-safe date and shift-minute utilities.
 * Uses IANA timezone identifiers (e.g. "Asia/Kolkata", "America/New_York").
 */

export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

export function getTimePartsInTimeZone(
  date: Date,
  timeZone: string
): { hour: number; minute: number; second: number; weekday: number } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const rawHour = Number(map.hour ?? "0");
  return {
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute ?? "0"),
    second: Number(map.second ?? "0"),
    weekday: weekdayMap[map.weekday ?? "Sun"] ?? 0,
  };
}

export function getMinutesOfDayInTimeZone(date: Date, timeZone: string): number {
  const { hour, minute } = getTimePartsInTimeZone(date, timeZone);
  return hour * 60 + minute;
}

export function parseHHMMToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid HH:mm time string: "${hhmm}"`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function getTimeZoneOffsetMs(instant: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(instant)) {
    map[part.type] = part.value;
  }
  const hour = Number(map.hour ?? "0") === 24 ? 0 : Number(map.hour ?? "0");
  const asIfUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    hour,
    Number(map.minute),
    Number(map.second)
  );
  return asIfUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Converts a wall-clock date ("YYYY-MM-DD") and time ("HH:mm" or "HH:mm:ss")
 * in the given IANA timezone into the corresponding UTC Date.
 */
export function zonedDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone: string
): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(
    timeStr.trim()
  );
  if (!dateMatch || !timeMatch) {
    throw new Error(`Invalid date/time: "${dateStr}" "${timeStr}"`);
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? "0");

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: "${dateStr}"`);
  }

  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  // Two-pass offset resolution so DST boundaries settle correctly.
  let offset = getTimeZoneOffsetMs(new Date(wallClockAsUtc), timeZone);
  let utcMs = wallClockAsUtc - offset;
  offset = getTimeZoneOffsetMs(new Date(utcMs), timeZone);
  utcMs = wallClockAsUtc - offset;

  return new Date(utcMs);
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthDateStrings(year: number, month: number): string[] {
  const totalDays = getDaysInMonth(year, month);
  const mm = String(month).padStart(2, "0");
  const dates: string[] = [];
  for (let day = 1; day <= totalDays; day += 1) {
    dates.push(`${year}-${mm}-${String(day).padStart(2, "0")}`);
  }
  return dates;
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) {
    throw new Error(`Invalid YYYY-MM-DD date string: "${dateStr}"`);
  }
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function enumerateDateRange(startDate: string, endDate: string): string[] {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }
  const result: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}
