import { LIMITS } from "./prefs";

export const SESSION_PRESETS = [15, 30, 60];

/**
 * Scales an unrounded hourly amount to a session. Display only: ranking and scoring stay per hour,
 * and a session sells the same share of the 24h volume per hour as the hourly value assumes.
 */
export const forSession = (perHour: number, minutes: number) => (perHour * minutes) / 60;

/** An expected count with at most one decimal: "0", "<0.1", "2.5", "30". */
export function formatCount(n: number): string {
  if (n === 0) return "0";
  if (n < 0.1) return "<0.1";
  return n.toFixed(1).replace(/\.0$/, "");
}

export function parseMinutes(text: string): number | undefined {
  const digits = text.trim();
  if (!/^\d+$/.test(digits)) return undefined;
  const n = Number(digits);
  const { min, max } = LIMITS.sessionMinutes;
  return n >= min && n <= max ? n : undefined;
}
