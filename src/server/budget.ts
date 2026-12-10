import type { ClockAnchor } from "./clock-anchor.ts";
import { readClock } from "./clock-anchor.ts";

/**
 * The daily spending limit. Money is real, so its day is a real one, from
 * midnight to midnight UTC, however fast the world's own clock is running.
 */

export const REAL_DAY_MS = 24 * 60 * 60 * 1000;

/** The real time at which the spending day containing `realNow` began. */
export const spendingDayStart = (realNow: number): number =>
  Math.floor(realNow / REAL_DAY_MS) * REAL_DAY_MS;

/** Reads a limit in dollars from configuration. Anything else is no limit. */
export const readBudget = (value: string | undefined): number | null => {
  const dollars = Number(value);

  return value !== undefined && Number.isFinite(dollars) && dollars > 0
    ? dollars
    : null;
};

/**
 * The world time until which Bigfish must rest because the day's money is
 * spent, or null if there is still some left. It is the moment the next
 * spending day begins.
 */
export const restUntil = (
  budget: number | null,
  spentToday: number,
  realNow: number,
  anchor: ClockAnchor
): number | null =>
  budget !== null && spentToday >= budget
    ? readClock(anchor, spendingDayStart(realNow) + REAL_DAY_MS)
    : null;
