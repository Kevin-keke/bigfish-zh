import type { GiftOnMap } from "../../world/gifts.ts";
import { LETTERBOX_PLACE, waitingIn } from "../../world/gifts.ts";
import { PLACES, PLACE_IDS } from "../../world/map.ts";

/** What is in the letterbox, in words, for anyone who cannot see it. */
export const describeLetterbox = (waiting: number): string =>
  `The letterbox at ${PLACES[LETTERBOX_PLACE].name}: ${waiting} waiting for Bigfish to look in`;

/** What Bigfish kept at a place, in words, for anyone who cannot see it. */
export const describeMarks = (place: string, kept: number): string =>
  `${place}: ${kept} that Bigfish kept`;

/**
 * What visitors have left on the island: a line for the letterbox if there
 * is anything in it, then one for each place with something Bigfish kept.
 */
export const describeGifts = (gifts: readonly GiftOnMap[]): string[] => {
  const waiting = waitingIn(gifts);

  const kept = PLACE_IDS.map((id) => ({
    count: gifts.filter((gift) => gift.state === "kept" && gift.place === id)
      .length,
    id,
  })).filter((place) => place.count > 0);

  return [
    ...(waiting > 0 ? [describeLetterbox(waiting)] : []),
    ...kept.map((place) => describeMarks(PLACES[place.id].name, place.count)),
  ];
};
