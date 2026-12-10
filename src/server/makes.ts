import { MAKE_PLACE } from "../world/activities.ts";
import type { Creature } from "../world/creature.ts";
import { dayNumber } from "../world/creature.ts";
import { PLACES } from "../world/map.ts";
import type { MadeThing } from "../world/pages.ts";
import type { WorldEvent } from "../world/world.ts";

/**
 * How what Bigfish makes is told: to Bigfish and anyone watching once a thing is
 * finished, and on the page that shows everything Bigfish has made.
 */

// The rows below are type aliases, not interfaces, so that they fit the row
// type SQLite expects.

/** Something Bigfish has set out to make, and how far along it is. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Making = {
  id: number;
  what: string;
  /** Waiting to be started, or under way. */
  status: "pending" | "making";
  /** The session that is making it, once there is one. */
  session: string | null;
  /** When that session was started, in real time. */
  begun_real_at: number | null;
};

/** Something Bigfish set out to make, now that it is over. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Finished = {
  id: number;
  what: string;
  status: "done" | "failed";
  title: string | null;
  shows: string | null;
};

/** Something Bigfish made, as it is shown to anyone. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type MadeRow = {
  id: number;
  what: string;
  title: string;
  shows: string;
  width: number;
  height: number;
  told_at: number;
};

/** The page that shows what Bigfish has made. */
export const GALLERY_PATH = "/gallery";

/** Where in the bucket the picture of a made thing is kept. */
export const madeKey = (id: number): string => `made/${id}.png`;

/**
 * What Bigfish is told, and viewers are shown, once a thing is finished or has
 * come to nothing. What it shows is the maker's line, already checked.
 */
export const newsOfMake = (finished: Finished, at: number): WorldEvent => {
  const shed = PLACES[MAKE_PLACE].name;

  if (finished.status !== "done" || finished.title === null) {
    return {
      at,
      kind: "made",
      text: `Bigfish tried to make ${finished.what} at the workbench in ${shed}, but it would not come together.`,
    };
  }

  return {
    at,
    kind: "made",
    link: GALLERY_PATH,
    text: `Bigfish made “${finished.title}” at the workbench in ${shed}. ${finished.shows ?? ""}`.trim(),
  };
};

export const madeView = (row: MadeRow, creature: Creature): MadeThing => ({
  at: row.told_at,
  day: dayNumber(creature, row.told_at),
  height: row.height,
  id: row.id,
  shows: row.shows,
  title: row.title,
  what: row.what,
  width: row.width,
});
