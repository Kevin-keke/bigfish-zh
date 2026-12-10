import type { AnimalKind } from "./animals.ts";
import { animalsAt, isAsleep } from "./animals.ts";
import type { DayPhase } from "./clock.ts";
import { SECOND, dayPhase } from "./clock.ts";
import { areLampsComingOn, isDark } from "./daylight.ts";
import type { LandmarkId } from "./landmarks.ts";
import { LANDMARKS, isUncovered, landmarksNear } from "./landmarks.ts";
import type { PlaceId } from "./map.ts";
import type { MoonPhase } from "./moon.ts";
import { moonAt } from "./moon.ts";
import { createRandom, hash32 } from "./random.ts";
import type { Tide, TideState } from "./tide.ts";
import { tideAt } from "./tide.ts";
import type { Weather } from "./weather.ts";
import { WEATHER_SLOT_MS, weatherAt } from "./weather.ts";
import type { Bees, Berries, Gourds, Oranges } from "./year.ts";
import { yearAt } from "./year.ts";

/**
 * What there is to see from where Bigfish stands. The mind is told where it
 * is and what can be done there, and nothing of what the place looks like.
 * Having a look round tells it: the things that stand there, how
 * the light is, what the weather has left and what the animals are up to.
 * By the sea it tells how the tide is, and after dark how the moon is.
 * Where something keeps the year, it tells what is in flower or in fruit.
 *
 * All of it is worked out from the place, the time and the world's seed, so
 * it is true of the island as anyone watching sees it. These are plain
 * statements of what is there. What Bigfish makes of them is Bigfish's own.
 */

/**
 * What stands at each place, as the scene draws it. Each is said as it
 * would follow "There is" or "There are": one thing begins with "a", "an"
 * or "the", and anything else is taken to be more than one. A change to
 * what is drawn there belongs here too.
 */
const STANDING: Readonly<Record<PlaceId, readonly string[]>> = {
  cafe: [
    "a hatch to serve from, with a radio, a coffee machine and a cake on the counter",
    "a table and two stools out the front, under a parasol",
    "a chalkboard on the wall behind the table",
    "a sign with a cup on it, hanging by the door",
    "an old computer under a lean-to round the side",
    "barrels and crates stacked along the far wall",
  ],
  cove: [
    "a parasol stuck in the sand, with a towel under it",
    "an old blue boat pulled up at the west end of the sand",
    "a log of driftwood lying on the sand",
    "boulders at either end of the beach",
    "a buoy bobbing a little way off the beach",
    "a small crate by the parasol",
  ],
  hollow: [
    "the round bed under its tarp",
    "a striped mat on the ground in front of the bed",
    "a crate by the bed, with a mug and two books on it",
    "a lantern hung from the pole at the front of the tarp",
    "a stump with a plant in a pot on it",
    "a blue letterbox on a post at the edge of the camp, where what visitors send is left",
    "tea-trees standing in a ring round the camp",
    "a run of old stone wall beside the track to the Leafy Patch",
  ],
  jetty: [
    "planks running out over the shallows on squared posts",
    "a boat moored alongside",
    "a bench above the shore, looking out to sea",
    "barrels and crates stacked where the jetty leaves the shore",
    "a signpost where the two tracks meet",
    "a buoy out past the end of the planks",
    "rocky islets a long way out",
  ],
  lookout: [
    "the flag on its post at the top of the hill",
    "a shelter a little way down the hill: a tiled roof on four posts, with a bench under it",
    "a cairn of piled stones off to the east",
    "the whole island laid out below, as far as the sea on every side",
  ],
  patch: [
    "a bed of soft leaves inside a fence",
    "berry bushes along the fence",
    "a row of cabbages in the bed",
    "a pot hung over a small fire, in a ring of stones",
    "an enamel bowl heaped with berries, set down in the leaves",
    "a signpost where the tracks meet",
    "rows of orange trees a way off to the south",
  ],
  shed: [
    "a tiled roof on timber posts, open at the front",
    "the workbench, and shelves of pots against the back wall",
    "a woodpile at one end",
    "a washing line with cloths on it",
    "a signpost where the tracks meet",
  ],
  soak: [
    "a ring of stones round the pool",
    "a bench on the bank",
    "a signpost where the tracks meet",
    "three beehives over to the east",
    "a run of old stone wall beyond the beehives",
    "orange trees over to the west",
  ],
};

/** What stands at each landmark, and what can be seen from it. */
const STANDING_OUT: Readonly<Record<LandmarkId, readonly string[]>> = {
  bench: [
    "a bench looking out to sea",
    "the jetty running out over the water below",
    "a boat moored beside the jetty",
    "a signpost back where the tracks meet",
  ],
  boat: [
    "an old blue boat pulled up on the sand",
    "boulders where the sand runs out",
    "the parasol back along the beach",
    "a buoy bobbing a little way out",
  ],
  cairn: [
    "a cairn of stones, piled one on another",
    "the flag on its post, a little way along the hilltop",
    "the roof of the shelter, down the hill",
    "the sea to the north, not far below",
  ],
  hives: [
    "three beehives standing together",
    "a run of old stone wall beyond them",
    "a bench down by the pool",
    "the pool itself, back the way you came",
  ],
  pools: [
    "low rocks, dark and wet, with the sea left behind in the hollows of them",
    "a starfish in one of the pools",
    "a strand of weed lying flat on the rock where the water left it",
    "limpets stuck fast to the rock",
    "the wet sand running down to the water's edge",
    "the parasol, back up the beach",
  ],
  orchard: [
    "orange trees standing in rows",
    "a ladder leaning against one of the trees",
    "baskets left on the grass",
    "a wheelbarrow",
    "a scarecrow at the far edge",
    "a thick growth of grass under the trees",
  ],
  wall: [
    "a run of old stone wall",
    "the track to the Leafy Patch going by on the far side of it",
    "the tea-trees of the Hollow, back the way you came",
  ],
};

/** How many of the things that stand at a place a wander round it takes in. */
const SEEN_ON_A_WANDER = 3;

/**
 * How the light is at each time of day. The island's evening is a long one,
 * so the last two are not told by the clock's own dusk and night: the lamps
 * and the dark are told when the picture has them (`lightSeen`).
 */
const LIGHT: Readonly<Record<DayPhase, string>> = {
  afternoon: "The afternoon light is warm, and the shadows are getting longer.",
  dawn: "The sun is only just up, and the light is thin.",
  dusk: "The sun is low, and the shadows are long.",
  midday: "The sun is high, and the shadows are short.",
  morning: "The morning light is clear.",
  night: "It is dark, and the lamps are lit.",
};

/** How it is as the lamps come on, with the sun still up. */
const LAMPS_COMING_ON =
  "The sun is low, the shadows are long and the lamps are coming on.";

/**
 * How the light is at a moment. It is dark when the sun is down, and the
 * lamps come on a while before that, at the hours the scene draws them.
 */
const lightSeen = (at: number): string => {
  if (isDark(at)) {
    return LIGHT.night;
  }

  return areLampsComingOn(at) ? LAMPS_COMING_ON : LIGHT[dayPhase(at)];
};

/** The moon as it looks through its month, on a night it can be seen. */
const MOON: Readonly<Record<MoonPhase, string>> = {
  "first quarter": "Half of the moon is lit, and it is growing.",
  full: "The moon is full, and the night is bright.",
  "last quarter": "Half of the moon is lit, and it is shrinking.",
  new: "There is no moon, and the night is very dark.",
  "waning crescent": "The moon is down to a thin crescent.",
  "waning gibbous": "The moon is a little past full.",
  "waxing crescent": "The moon is a thin crescent, and growing.",
  "waxing gibbous": "The moon is nearly full.",
};

/** How the sea looks at each part of a tide, from the shore. */
const TIDE: Readonly<Record<TideState, string>> = {
  falling: "The tide is going out.",
  high: "The tide is high, and the water is well up the shore.",
  low: "The tide is out, and the shore is wet a long way down.",
  rising: "The tide is coming in.",
};

/** The same at the biggest tides, where they are any different to see. */
const SPRING_TIDE: Readonly<Partial<Record<TideState, string>>> = {
  high: "The tide is very high, higher up the shore than most days.",
  low: "The tide is a long way out, further than most days.",
};

/** The places and the landmarks that the sea is near enough to be seen from. */
const BY_THE_SEA: ReadonlySet<PlaceId> = new Set(["cove", "jetty"]);

const OUT_BY_THE_SEA: ReadonlySet<LandmarkId> = new Set([
  "bench",
  "boat",
  "pools",
]);

/** What each kind of weather does to what can be seen. */
const AIR: Readonly<Record<Weather, string | null>> = {
  breezy: "The wind is moving the grass and the trees.",
  clear: null,
  hot: "The heat has everything very still.",
  rain: "Rain is coming down on all of it.",
};

/** Where each kind of animal is to be seen while it is up and about. */
const ABOUT: Readonly<Record<AnimalKind, string>> = {
  birds: "The birds are hopping about on the ground.",
  fish: "Fish are moving in the shallows.",
  frogs: "The frogs are sitting about in the damp.",
  rabbits: "The rabbits are out in the grass.",
};

/** Keeps the choice of what a wander takes in apart from everything else that is hashed. */
const WANDER_SALT = 4421;

/** `count` of some things, chosen by a seed, in the order they were given. */
const some = <Thing>(
  things: readonly Thing[],
  count: number,
  seed: number
): Thing[] => {
  const random = createRandom(seed);
  const left = things.map((_thing, index) => index);
  const chosen: number[] = [];

  while (chosen.length < count && left.length > 0) {
    const [index] = left.splice(Math.floor(random() * left.length), 1);

    if (index !== undefined) {
      chosen.push(index);
    }
  }

  return chosen
    .toSorted((first, second) => first - second)
    .flatMap((index) => things[index] ?? []);
};

/** A thing with a comma or a colon of its own in the naming of it. */
const HAS_PARTS = /[,:]/u;

/**
 * A few things as one list in words: "a, b and c". Where any of them has a
 * comma of its own they are set apart with semicolons, so that the list
 * cannot be read as a longer one.
 */
export const listed = (things: readonly string[]): string => {
  const last = things.at(-1) ?? "";

  if (things.length < 2) {
    return last;
  }

  const rest = things.slice(0, -1);

  return things.some((thing) => HAS_PARTS.test(thing))
    ? `${rest.join("; ")}; and ${last}`
    : `${rest.join(", ")} and ${last}`;
};

/** What the weather has left behind, if the last change was out of the rain. */
const leftBehind = (at: number, seed: number): string | null => {
  const wasRaining = weatherAt(at - WEATHER_SLOT_MS, seed) === "rain";

  return wasRaining && weatherAt(at, seed) !== "rain"
    ? "Everything is still wet from the rain."
    : null;
};

/**
 * What the animals that live beside a place are doing at a moment. The ones
 * that sleep have gone to ground from the hour the scene settles them.
 */
const animalsSeen = (place: PlaceId, at: number): string | null => {
  const animals = animalsAt(place);

  if (animals === null) {
    return null;
  }

  return isAsleep(animals, at)
    ? `The ${animals} have gone to ground for the night.`
    : ABOUT[animals];
};

/**
 * The sky and the weather as they are at a moment, and what they have left.
 * On a night with no rain there are the stars, and the moon as it is.
 */
export const skySeen = (at: number, seed: number): string[] => {
  const weather = weatherAt(at, seed);
  const clear = weather !== "rain";
  const light = lightSeen(at);

  return [
    isDark(at) && clear
      ? `${light} The stars are out. ${MOON[moonAt(at).phase]}`
      : light,
    AIR[weather],
    leftBehind(at, seed),
  ].flatMap((line) => line ?? []);
};

/** Where a look is had from: a place, or a landmark off the track from it. */
export interface Outlook {
  placeId: PlaceId;
  landmark?: LandmarkId;
}

/** Whether the sea is near enough to somewhere to see how the tide is. */
export const isByTheSea = (from: Outlook): boolean =>
  from.landmark === undefined
    ? BY_THE_SEA.has(from.placeId)
    : OUT_BY_THE_SEA.has(from.landmark);

/** The tide where it can be seen from, or null where it cannot. */
export const tideSeenFrom = (
  from: Outlook,
  at: number,
  seed: number
): Tide | null => (isByTheSea(from) ? tideAt(at, seed) : null);

/** What the tide has left showing near by, of what the sea is mostly over. */
const leftShowing = (from: Outlook, at: number, seed: number): string[] =>
  landmarksNear(from.placeId)
    .filter((id) => id !== from.landmark && isUncovered(id, at, seed))
    .flatMap((id) => LANDMARKS[id].showing ?? []);

/**
 * How the tide looks from the shore, in a sentence, and what it has left
 * out of the water that is under it most of the day.
 */
const tideSeen = (from: Outlook, at: number, seed: number): string | null => {
  const tide = tideSeenFrom(from, at, seed);

  if (tide === null) {
    return null;
  }

  return [
    (tide.spring ? SPRING_TIDE[tide.state] : undefined) ?? TIDE[tide.state],
    ...leftShowing(from, at, seed),
  ].join(" ");
};

/**
 * Whether a thing is one thing, by how it is named: "a bench" and "the flag"
 * are, and "boulders" and "three beehives" are more than one.
 */
const ONE = /^(?:an?|the) /u;

/**
 * Everything that stands somewhere, as one sentence. A look tells all of it
 * every time: told only some, Bigfish takes what is left out to have gone.
 */
const standingSeen = (standing: readonly string[]): string => {
  // The sentence agrees with the first thing in it.
  const opening = ONE.test(standing[0] ?? "") ? "There is" : "There are";

  return `${opening} ${listed(standing)}.`;
};

/** What a wander says of the things it did not take in. */
const REST_STANDS = " The rest of what stands here is where it always is.";

/**
 * A few of the things that stand at a place, as a wander round it takes
 * them in. It is said as what the wander took in, and not as what is there,
 * so that the next wander can take in others. It says too that the rest has
 * gone nowhere: left unsaid, a thing the last wander took in and this one
 * did not is taken to have gone.
 */
const wanderSeen = (
  standing: readonly string[],
  at: number,
  salted: number
): string => {
  const moment = hash32(Math.floor(at / SECOND), salted);
  const taken = some(standing, SEEN_ON_A_WANDER, moment);
  const rest = taken.length < standing.length ? REST_STANDS : "";

  return `The wander took in ${listed(taken)}.${rest}`;
};

const ORANGES: Readonly<Record<Oranges, string>> = {
  blossom: "The orange trees are in blossom, white among the leaves.",
  green: "The fruit on the orange trees is small and green.",
  ripe: "The orange trees are heavy with ripe fruit, and some of it has dropped in the grass.",
  turning: "The fruit on the orange trees is turning from green to orange.",
};

const BERRIES: Readonly<Record<Berries, string>> = {
  flower: "The berry bushes are in flower.",
  over: "There are no berries on the bushes.",
  ripe: "The berry bushes are heavy with ripe berries.",
};

const GOURDS: Readonly<Record<Gourds, string | null>> = {
  growing: "Small green gourds are growing in the bed.",
  none: null,
  ripe: "The gourds in the bed have grown fat and ripe.",
};

const BEES: Readonly<Record<Bees, string>> = {
  busy: "Bees are coming and going at the hives.",
  few: "Only a few bees are about the hives.",
  quiet: "No bees are flying, and the hives are quiet.",
};

/**
 * How the bees are at a moment. Whatever the time of year, they keep in
 * through the night and out of the rain.
 */
const beesSeen = (at: number, seed: number): string => {
  const kept = isDark(at) || weatherAt(at, seed) === "rain";

  return BEES[kept ? "quiet" : yearAt(at).bees];
};

/**
 * What is in flower or in fruit where Bigfish is, at this time of the year:
 * the orange trees out at the orchard, the bees out at the hives, and the
 * bushes and the bed at the Leafy Patch. Nowhere else keeps the year.
 */
const yearSeen = (from: Outlook, at: number, seed: number): string | null => {
  const year = yearAt(at);

  if (from.landmark === "orchard") {
    return ORANGES[year.oranges];
  }

  if (from.landmark === "hives") {
    return beesSeen(at, seed);
  }

  if (from.landmark !== undefined || from.placeId !== "patch") {
    return null;
  }

  return [BERRIES[year.berries], GOURDS[year.gourds]]
    .flatMap((line) => line ?? [])
    .join(" ");
};

/**
 * What Bigfish sees on having a look round, at a place or out at a landmark:
 * everything that stands there, and how the sea, the year, the sky and the
 * animals are. It goes by when the look began, so the same look is always
 * told the same way, and a look at another hour or in other weather is told
 * differently. The animals keep to the places, so none are seen out at a
 * landmark.
 */
export const lookAround = (from: Outlook, at: number, seed: number): string =>
  [
    standingSeen(
      from.landmark === undefined
        ? STANDING[from.placeId]
        : STANDING_OUT[from.landmark]
    ),
    tideSeen(from, at, seed),
    yearSeen(from, at, seed),
    ...skySeen(at, seed),
    from.landmark === undefined ? animalsSeen(from.placeId, at) : null,
  ]
    .flatMap((line) => line ?? [])
    .join(" ");

/**
 * What Bigfish takes in on a wander round a place that goes nowhere in
 * particular: some of what stands there, and how the day is.
 */
export const lookAbout = (place: PlaceId, at: number, seed: number): string =>
  [
    wanderSeen(STANDING[place], at, seed + WANDER_SALT),
    tideSeen({ placeId: place }, at, seed),
    yearSeen({ placeId: place }, at, seed),
    ...skySeen(at, seed),
  ]
    .flatMap((line) => line ?? [])
    .join(" ");
