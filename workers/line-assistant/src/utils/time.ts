/**
 * Taiwan Time (UTC+8 / Asia/Taipei) utility functions.
 */

export function getTaiwanDate(date: Date = new Date()): Date {
  // Convert current time to UTC+8
  const utc = date.getTime() + date.getTimezoneOffset() * 60000;
  return new Date(utc + 3600000 * 8);
}

export interface TaiwanDateParts {
  year: number;
  rocYear: number;
  month: string;
  day: string;
  compact: string;   // e.g. "20261126"
  slash: string;     // e.g. "2026/11/26"
  dash: string;      // e.g. "2026-11-26"
  rocSlash: string;  // e.g. "115/11/26"
}

export function getTaiwanDateParts(date: Date = new Date()): TaiwanDateParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);

  const yearStr = parts.find((p) => p.type === "year")?.value || "2026";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  const year = Number(yearStr);
  const rocYear = year - 1911;

  return {
    year,
    rocYear,
    month,
    day,
    compact: `${yearStr}${month}${day}`,
    slash: `${yearStr}/${month}/${day}`,
    dash: `${yearStr}-${month}-${day}`,
    rocSlash: `${rocYear}/${month}/${day}`
  };
}

export function getTaiwanTimeString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date);
}

export function getTaiwanShortTime(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

export function getTaiwanDateOnly(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}
