import { areSettled } from "./daylight.ts";
import type { PlaceId } from "./map.ts";
import { PLACE_IDS } from "./map.ts";

/**
 * The other animals on the island. They have no minds of their own and the
 * world never moves them: each lot keeps to its own corner, beside one of
 * the places, and Bigfish can go and sit with them for the company. What they
 * are seen getting up to is in `sights.ts`.
 */

export const ANIMAL_KINDS = ["rabbits", "frogs", "birds", "fish"] as const;

export type AnimalKind = (typeof ANIMAL_KINDS)[number];

/**
 * Which animals live beside each place. Some places have none. The fish
 * are in the shallows off the Cove, and are sat with from the water's edge.
 */
const LIVING_AT: Readonly<Partial<Record<PlaceId, AnimalKind>>> = {
  cafe: "birds",
  cove: "fish",
  hollow: "frogs",
  lookout: "birds",
  patch: "rabbits",
  shed: "rabbits",
  soak: "frogs",
};

/** The animals that live beside a place, or null if none do. */
export const animalsAt = (place: PlaceId): AnimalKind | null =>
  LIVING_AT[place] ?? null;

/** Every place that has animals living beside it. */
export const ANIMAL_PLACES: readonly PlaceId[] = PLACE_IDS.filter(
  (place) => animalsAt(place) !== null
);

/** The animals that go to ground when the light goes. The rest stay up. */
const SLEEPERS: ReadonlySet<AnimalKind> = new Set(["birds", "rabbits"]);

/** Whether a kind of animal is one that sleeps the night through. */
export const isSleeper = (kind: AnimalKind): boolean => SLEEPERS.has(kind);

/** Whether a kind of animal has gone to ground for the night at a moment. */
export const isAsleep = (kind: AnimalKind, at: number): boolean =>
  isSleeper(kind) && areSettled(at);
