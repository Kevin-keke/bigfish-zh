import type { DayPhase } from "./clock.ts";
import { dayPhase } from "./clock.ts";
import type { Creature } from "./creature.ts";
import type { Needs } from "./needs.ts";
import { NEED_IDS } from "./needs.ts";

/**
 * Bigfish's two feelings, each from -1 to 1. They aren't stored: both are worked
 * out from the needs, the time of day and how recent events went.
 */

const clampFeeling = (value: number): number =>
  Math.min(1, Math.max(-1, value));

/**
 * Where mood sits when every need is met. It is high on purpose: Bigfish is an
 * optimistic animal, so a dip stands out.
 */
export const RESTING_MOOD = 0.6;

/** A need only starts to weigh on mood once it drops below this. */
const WORRY_BELOW = 0.5;

/** How much each need can pull mood down when it is empty. */
const MOOD_WEIGHTS: Readonly<Needs> = {
  belly: 0.45,
  comfort: 0.3,
  social: 0.45,
  curiosity: 0.3,
  rest: 0.3,
};

/** Makes a small shortfall matter a little and a big one matter a lot. */
const SHORTFALL_CURVE = 1.5;

export const moodOf = (creature: Creature): number => {
  let mood = RESTING_MOOD + creature.moodBump;

  for (const id of NEED_IDS) {
    const shortfall =
      Math.max(0, WORRY_BELOW - creature.needs[id]) / WORRY_BELOW;

    mood -= MOOD_WEIGHTS[id] * shortfall ** SHORTFALL_CURVE;
  }

  return clampFeeling(mood);
};

/** Capybaras are liveliest from dusk on, and slow down in the midday heat. */
const PHASE_ENERGY: Readonly<Record<DayPhase, number>> = {
  afternoon: 0,
  dawn: 0.05,
  dusk: 0.15,
  midday: -0.1,
  morning: 0.05,
  night: 0.15,
};

export const energyOf = (creature: Creature): number => {
  const rested = creature.needs.rest * 2 - 1;

  return clampFeeling(rested + PHASE_ENERGY[dayPhase(creature.at)]);
};
