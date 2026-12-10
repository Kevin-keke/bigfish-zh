import type { Action } from "../../world/actions.ts";
import { HOME } from "../../world/actions.ts";
import { USES, USE_KINDS } from "../../world/activities.ts";
import { ANIMAL_PLACES } from "../../world/animals.ts";
import type { PlaceId } from "../../world/map.ts";
import { PLACES } from "../../world/map.ts";
import type { NeedId } from "../../world/needs.ts";
import { NEED_IDS } from "../../world/needs.ts";
import { createRandom, hash32 } from "../../world/random.ts";
import type { Mind, Turn } from "./mind.ts";
import { trustWords } from "./moderation.ts";
import type { Observation } from "./observation.ts";

/**
 * A stand-in mind with no AI in it. It looks after whichever need is lowest,
 * wanders when all is well, comes in under cover when it rains and heads
 * home before bed. It exists so the world and the viewer can run, and be
 * tested, before the real mind is connected.
 *
 * It never says a word. Anything it said would be a line somebody wrote for
 * it, said over and over, and Bigfish's thoughts are meant to be Bigfish's own.
 */

/** A need below this is worth doing something about. */
const ACT_BELOW = 0.45;

/**
 * Start for home when the next sleep is this close: a little longer than
 * the longest walk home. A sleep is only half an hour, four times a day, so
 * it is no time to be far from bed, and no reason to give up the hour
 * before it either.
 */
const HOME_MARGIN_SECONDS = 5 * 60;

type Random = () => number;

const pick = <T>(items: readonly T[], random: Random): T | undefined =>
  items[Math.floor(random() * items.length)];

/** Makes a close place more likely to be picked without ruling out a far one. */
const NEARNESS_SECONDS = 60;

/**
 * Somewhere else that is for the given need. Closer places are more likely,
 * so Bigfish mostly takes the short walk but still turns up everywhere.
 */
const placeFor = (
  need: NeedId,
  observation: Observation,
  random: Random
): PlaceId | undefined => {
  const serving = new Set<PlaceId>([
    ...USE_KINDS.filter((kind) => USES[kind].serves === need).map(
      (kind) => USES[kind].place
    ),
    // The animals are company too, wherever they live.
    ...(need === "social" ? ANIMAL_PLACES : []),
  ]);

  const options = observation.elsewhere.filter((other) =>
    serving.has(other.place)
  );

  const weights = options.map(
    (other) => 1 / (other.walkSeconds + NEARNESS_SECONDS)
  );

  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);

  for (const [index, option] of options.entries()) {
    roll -= weights[index] ?? 0;

    if (roll <= 0) {
      return option.place;
    }
  }

  return options.at(-1)?.place;
};

const lowestNeed = (observation: Observation): NeedId => {
  let lowest: NeedId = "belly";

  for (const id of NEED_IDS) {
    if (observation.needs[id] < observation.needs[lowest]) {
      lowest = id;
    }
  }

  return lowest;
};

const headHome = (observation: Observation): Action =>
  observation.place === HOME && observation.landmark === null
    ? { minutes: 2, type: "wait" }
    : { place: HOME, type: "go_to" };

const tendTo = (
  need: NeedId,
  observation: Observation,
  random: Random
): Action | null => {
  // Out at a landmark there is nothing to use, whatever the place is for.
  const helpsHere =
    observation.landmark === null &&
    USES[observation.use.kind].gains[need] !== undefined;

  if (helpsHere && observation.use.readyInSeconds === 0) {
    return { type: "use_place" };
  }

  if (need === "social" && observation.animals?.readyInSeconds === 0) {
    return { type: "watch" };
  }

  const place = placeFor(need, observation, random);

  return place === undefined ? null : { place, type: "go_to" };
};

const ROAM_CHANCE = 0.4;
const ENJOY_CHANCE = 0.25;
const WATCH_CHANCE = 0.1;
const LOOK_CHANCE = 0.15;
const WAIT_MIN_MINUTES = 2;
const WAIT_SPREAD_MINUTES = 8;

/** How often, with nothing else to do, it leaves the track for a wander. */
const OFF_TRACK_CHANCE = 0.08;

/**
 * A nap is only taken for the pleasure of it with less rest than this.
 * Bigfish sleeps four times a day as it is, and wakes from each one rested.
 */
const NAP_BELOW = 0.8;

/** Whether the thing this place is for is worth doing with nothing pressing. */
const wouldEnjoy = ({ landmark, needs, use }: Observation): boolean =>
  landmark === null &&
  use.readyInSeconds === 0 &&
  (use.kind !== "nap" || needs.rest < NAP_BELOW);

/** Whether there is cover from the weather where Bigfish is. */
const isCovered = (observation: Observation): boolean =>
  observation.landmark === null && PLACES[observation.place].sheltered;

/** Whether a wander from here would be let go ahead. */
const canWander = ({ wander }: Observation): boolean =>
  wander !== null && (wander.to !== null || wander.readyInSeconds === 0);

/** The nearest other place with something to get under. */
const nearestCover = (observation: Observation): PlaceId | undefined =>
  observation.elsewhere
    .filter((other) => PLACES[other.place].sheltered)
    .toSorted((one, other) => one.walkSeconds - other.walkSeconds)
    .at(0)?.place;

const passTheTime = (observation: Observation, random: Random): Action => {
  const raining = observation.weather === "rain";

  // With nothing pressing, rain is a reason to come in, and to stay in.
  if (raining && !isCovered(observation)) {
    const cover = nearestCover(observation);

    if (cover) {
      return { place: cover, type: "go_to" };
    }
  }

  const roll = random();
  const somewhere = pick(observation.elsewhere, random);

  if (roll < ROAM_CHANCE && somewhere && !raining) {
    return { place: somewhere.place, type: "go_to" };
  }

  if (roll < ROAM_CHANCE + ENJOY_CHANCE && wouldEnjoy(observation)) {
    return { type: "use_place" };
  }

  if (
    roll < ROAM_CHANCE + ENJOY_CHANCE + WATCH_CHANCE &&
    observation.animals?.readyInSeconds === 0
  ) {
    return { type: "watch" };
  }

  if (
    roll < ROAM_CHANCE + ENJOY_CHANCE + WATCH_CHANCE + LOOK_CHANCE &&
    observation.lookReadyInSeconds === 0
  ) {
    return { type: "inspect" };
  }

  if (random() < OFF_TRACK_CHANCE && !raining && canWander(observation)) {
    return { type: "wander" };
  }

  return {
    minutes: WAIT_MIN_MINUTES + Math.floor(random() * WAIT_SPREAD_MINUTES),
    type: "wait",
  };
};

/** The need most worth doing something about right now, if there is one. */
const pressingNeed = (observation: Observation): NeedId | null => {
  const lowest = lowestNeed(observation);

  return observation.needs[lowest] < ACT_BELOW ? lowest : null;
};

const choose = (observation: Observation, random: Random): Action => {
  if (observation.secondsUntilBedtime < HOME_MARGIN_SECONDS) {
    return headHome(observation);
  }

  const need = pressingNeed(observation);
  const tended = need === null ? null : tendTo(need, observation, random);

  return tended ?? passTheTime(observation, random);
};

export const createWanderer = (seed: number): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act): Promise<Turn> => {
    const random = createRandom(hash32(seed, observation.heartbeat));
    await act({
      action: choose(observation, random),
      id: `wanderer-${observation.heartbeat}`,
    });

    return { thought: null };
  },
});
