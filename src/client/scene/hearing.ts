import { animalsAt } from "../../world/animals.ts";
import type { AnimalKind } from "../../world/animals.ts";
import { SUNRISE, SUNSET } from "../../world/daylight.ts";
import { PLACE_IDS } from "../../world/map.ts";
import type { Point } from "../../world/map.ts";
import type { Weather } from "../../world/weather.ts";
import type { Mix } from "../sound/mix.ts";
import { METRES_PER_UNIT, SHORE } from "./island.ts";
import { HAUNTS, RADIO_AT } from "./layout.ts";
import { clamp, smoothstep } from "./maths.ts";
import { TREES } from "./planting.ts";
import { offLine } from "./sight.ts";
import { STRENGTH } from "./wind.ts";

/**
 * What the island sounds like from where the camera is. Close in, it is what
 * is near Bigfish: the sea if the shore is, leaves if trees are, whoever lives
 * by, and the radio while Bigfish listens to it. Pulled back to take in the
 * whole island, it is mostly the sea.
 */

/** What the camera is trained on, and how far back from it the camera is. */
export interface Ear {
  at: Point;
  /** In metres. */
  back: number;
}

export interface Heard extends Ear {
  /** The hour on the island's clock, from 0 up to 24. */
  hour: number;
  weather: Weather;
  /** Whether the radio at the Cafe is on, which it is while Bigfish listens. */
  radio: boolean;
  /** Whether Bigfish is eating, which is where the camera is looking. */
  eating: boolean;
  /** Whether Bigfish has the phone out, and is writing on it. */
  writing: boolean;
  /** Whether Bigfish is at the old computer, looking something up. */
  browsing: boolean;
}

/** How far a point is from the nearest stretch of shore, in metres. */
export const shoreFrom = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const [index, from] of SHORE.entries()) {
    const to = SHORE[(index + 1) % SHORE.length] ?? from;
    least = Math.min(least, offLine(point, from, to));
  }

  return least * METRES_PER_UNIT;
};

/** A tree is heard from this far off, in metres. */
const TREE_REACH = 14;

/** This many trees right beside it are as leafy as a spot gets. */
const TREES_FULL = 4;

/** How much there is in leaf round a point: 0 in the open, 1 in a grove. */
export const treesBy = (point: Point): number => {
  let leafy = 0;

  for (const tree of TREES) {
    const away =
      Math.hypot(tree.x - point.x, tree.y - point.y) * METRES_PER_UNIT;

    leafy += Math.max(0, 1 - away / TREE_REACH);
  }

  return Math.min(1, leafy / TREES_FULL);
};

/** The animals are heard from this far off, in metres. */
const ANIMAL_REACH = 28;

/** How near a point is to where a kind of animal lives: 1 is among them. */
const nearTo = (kind: AnimalKind, point: Point): number => {
  let nearest = 0;

  for (const place of PLACE_IDS) {
    const haunt = HAUNTS[place];

    if (haunt !== undefined && animalsAt(place) === kind) {
      const away =
        Math.hypot(haunt.at.x - point.x, haunt.at.y - point.y) *
        METRES_PER_UNIT;

      nearest = Math.max(nearest, 1 - smoothstep(away / ANIMAL_REACH));
    }
  }

  return nearest;
};

/** How long the light takes to come and go, in hours. */
const HALF_LIGHT = 1.4;
const NOON = 12;

/** How much of the night it is: 1 in the dark, 0 by day. */
export const nightAt = (hour: number): number =>
  hour < NOON
    ? 1 - smoothstep((hour - (SUNRISE - HALF_LIGHT)) / HALF_LIGHT)
    : smoothstep((hour - (SUNSET - HALF_LIGHT / 2)) / HALF_LIGHT);

/** The birds are at their loudest a little after the sun comes up. */
const CHORUS_AT = SUNRISE + 0.9;
const CHORUS_LASTS = 1.3;

/** How much the birds have to say at an hour: most at dawn, nothing at night. */
const birdsongAt = (hour: number): number => {
  const up =
    smoothstep((hour - (SUNRISE - 0.6)) / 1) *
    (1 - smoothstep((hour - (SUNSET - 1.6)) / HALF_LIGHT));

  const chorus = Math.exp(-(((hour - CHORUS_AT) / CHORUS_LASTS) ** 2));

  return up * (0.55 + 0.45 * chorus);
};

/** The sea is heard this faintly from anywhere on the island. */
const SEA_EVERYWHERE = 0.14;

/** From the water's edge it is at its loudest, and from this far it is gone. */
const SURF_FROM = 3;
const SURF_REACH = 42;

/** How far back the camera is as the whole island starts to be heard at once. */
const WHOLE_FROM = 40;
const WHOLE_BY = 160;

/** The radio is a small one: it is heard from this far off, in metres. */
const RADIO_REACH = 30;

/** How near a point is to the radio: 1 is beside it. */
const nearRadio = (point: Point): number =>
  1 -
  smoothstep(
    (Math.hypot(RADIO_AT.x - point.x, RADIO_AT.y - point.y) * METRES_PER_UNIT) /
      RADIO_REACH
  );

/**
 * What Bigfish is busy with makes a small sound: eating, the phone, the old
 * computer. Each is heard from as close as the camera usually is, and not
 * at all from this far back, in metres.
 */
const SMALL_FROM = 7;
const SMALL_GONE = 24;

/** How loud each of the island's sounds is, from where the camera is. */
export const mixFor = ({
  at,
  back,
  browsing,
  eating,
  hour,
  radio,
  weather,
  writing,
}: Heard): Mix => {
  const far = smoothstep((back - WHOLE_FROM) / (WHOLE_BY - WHOLE_FROM));
  const wet = weather === "rain";
  const wind = STRENGTH[weather];
  const trees = treesBy(at);
  const night = nightAt(hour);
  const beach = 1 - smoothstep((shoreFrom(at) - SURF_FROM) / SURF_REACH);

  const small = 1 - smoothstep((back - SMALL_FROM) / (SMALL_GONE - SMALL_FROM));

  return {
    birds:
      birdsongAt(hour) *
      (wet ? 0.15 : 1) *
      (0.3 + 0.7 * Math.max(nearTo("birds", at), trees * 0.6)) *
      (1 - 0.6 * far),
    computer: browsing ? small : 0,
    crickets: night * (wet ? 0.15 : 1) * (1 - 0.75 * far),
    frogs: nearTo("frogs", at) * (wet ? 1 : 0.3 + 0.7 * night) * (1 - far),
    leaves: wind * (0.3 + 0.7 * trees) * (1 - 0.4 * far),
    munching: eating ? small : 0,
    phone: writing ? small : 0,
    radio: radio ? nearRadio(at) * (1 - far) : 0,
    rain: wet ? 1 : 0,
    surf:
      clamp(
        SEA_EVERYWHERE + (1 - SEA_EVERYWHERE) * Math.max(beach, far * 0.85),
        0,
        1
      ) *
      (0.8 + 0.2 * wind),
  };
};
