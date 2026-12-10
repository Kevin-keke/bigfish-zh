/**
 * Bigfish's five needs. Each is a number from 0 (desperate) to 1 (content), and
 * each runs down over time until Bigfish does something about it.
 */

export const NEED_IDS = [
  "belly",
  "rest",
  "social",
  "curiosity",
  "comfort",
] as const;

export type NeedId = (typeof NEED_IDS)[number];

export type Needs = Record<NeedId, number>;

export const NEED_LABELS: Readonly<Record<NeedId, string>> = {
  belly: "肚子",
  comfort: "舒适",
  social: "社交",
  curiosity: "好奇",
  rest: "休息",
};

const MS_PER_SECOND = 1000;
const SECONDS_PER_HOUR = 3600;

/**
 * How many hours each need takes to run from content to desperate while Bigfish
 * is awake and not doing anything about it. A need starts to weigh on Bigfish
 * at about half way. Curiosity and hunger come round soonest. Tiredness
 * builds slowly, and never gets half way between one sleep and the next:
 * five and a half hours awake take a little over a quarter of it.
 *
 * These are long on purpose. Looking after all five takes a few hours of a
 * day, and the rest of the day is Bigfish's own.
 */
export const HOURS_TO_EMPTY: Readonly<Needs> = {
  belly: 6,
  comfort: 10,
  social: 8,
  curiosity: 5,
  rest: 20,
};

const perSecond = (hours: number): number => 1 / (hours * SECONDS_PER_HOUR);

/** How much of each need is lost per second, from the hours above. */
export const BASE_DRAIN: Readonly<Needs> = {
  belly: perSecond(HOURS_TO_EMPTY.belly),
  comfort: perSecond(HOURS_TO_EMPTY.comfort),
  social: perSecond(HOURS_TO_EMPTY.social),
  curiosity: perSecond(HOURS_TO_EMPTY.curiosity),
  rest: perSecond(HOURS_TO_EMPTY.rest),
};

export const clampUnit = (value: number): number =>
  Math.min(1, Math.max(0, value));

/** Needs after changing at the given rates per second for a length of time. */
export const driftNeeds = (
  needs: Needs,
  ratesPerSecond: Needs,
  ms: number
): Needs => {
  const seconds = ms / MS_PER_SECOND;
  const next = { ...needs };

  for (const id of NEED_IDS) {
    next[id] = clampUnit(needs[id] + ratesPerSecond[id] * seconds);
  }

  return next;
};
