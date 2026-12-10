/**
 * What an admin may change about how the island runs, while it runs.
 *
 * A setting is kept only once someone has changed it: an unset one is
 * whatever `wrangler.jsonc` gives (`CLOCK_SCALE`, `DAILY_BUDGET_DOLLARS`).
 * That way a deploy that changes the configuration is still what a fresh
 * island uses, and only a deliberate change by an admin overrides it.
 */
import {
  BUDGET_MOST,
  CLOCK_SCALE_LEAST,
  CLOCK_SCALE_MOST,
} from "../world/admin.ts";
import type { Json } from "./json.ts";
import { isNumber } from "./json.ts";

export interface Settings {
  /** World milliseconds per real millisecond, or null to use the config. */
  clockScale: number | null;
  /** The most a day may cost, in dollars. Null is no limit of its own. */
  budget: number | null;
}

export const NO_SETTINGS: Settings = { budget: null, clockScale: null };

/**
 * A clock scale as it may be set: a positive number within reason, or null
 * to leave it as configured. Anything else is not a scale at all.
 */
export const readScale = (
  value: Json | undefined
): number | null | undefined => {
  if (value === null) {
    return null;
  }

  if (!isNumber(value) || !Number.isFinite(value)) {
    return undefined;
  }

  return value >= CLOCK_SCALE_LEAST && value <= CLOCK_SCALE_MOST
    ? value
    : undefined;
};

/**
 * A daily limit as it may be set: no more than a sensible day, or null for
 * no limit of its own. Anything else is not a limit at all.
 */
export const readLimit = (
  value: Json | undefined
): number | null | undefined => {
  if (value === null) {
    return null;
  }

  if (!isNumber(value) || !Number.isFinite(value)) {
    return undefined;
  }

  return value > 0 && value <= BUDGET_MOST ? value : undefined;
};

/** What an admin asked to change, as the request carried it. */
export interface SettingsAsked {
  clockScale?: Json;
  budget?: Json;
}

/**
 * What comes of asking to change how the island runs: nothing at all if a
 * field asked for is no good, and otherwise what to keep.
 */
export type SettingsChange =
  | { ok: true; settings: Settings }
  | { ok: false; why: "scale" | "budget" };

export const changeSettings = (
  kept: Settings,
  asked: SettingsAsked
): SettingsChange => {
  const scale =
    asked.clockScale === undefined
      ? kept.clockScale
      : readScale(asked.clockScale);

  const budget =
    asked.budget === undefined ? kept.budget : readLimit(asked.budget);

  if (scale === undefined) {
    return { ok: false, why: "scale" };
  }

  if (budget === undefined) {
    return { ok: false, why: "budget" };
  }

  return { ok: true, settings: { budget, clockScale: scale } };
};
