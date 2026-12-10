import type { DiaryEntry, Errand } from "../world/pages.ts";
import type { WorldEvent } from "../world/world.ts";

/**
 * One thing Bigfish thought, with what Bigfish did about it and how Bigfish felt
 * then. The diary is these, in order.
 */
// A type alias, not an interface, so it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Thought = {
  heartbeat: number;
  /** The day of Bigfish's life it was thought on. */
  day: number;
  at: number;
  place: string;
  text: string;
  /** What Bigfish did, in a few words, if anything. */
  action: string | null;
  /** Whether the world let Bigfish do it: 1 or 0, or null if nothing was tried. */
  accepted: number | null;
  mood: number;
  energy: number;
};

/**
 * What Bigfish did is kept with a thought as a few words, the way
 * `labelAction` writes them: these are the two that carry words of Bigfish's.
 */
const ERRAND = /^(?<kind>browse|make) "(?<words>.*)"$/su;

/**
 * What a thought had Bigfish look up or make. It is only ever something the
 * world let Bigfish start: words that fail the check are refused before
 * anything is started, and they are never shown.
 */
export const errandOf = (thought: Thought): Errand | null => {
  if (thought.accepted !== 1 || thought.action === null) {
    return null;
  }

  const found = ERRAND.exec(thought.action)?.groups;
  const words = found?.words ?? "";

  if (words.length === 0) {
    return null;
  }

  return { kind: found?.kind === "make" ? "make" : "browse", words };
};

/**
 * A day's thoughts with one that was said again counted once. A mind whose
 * action the world refused often gives the very same thought with its next
 * try, word for word, and that is one thought, had once. It is kept as it
 * was first had, with what Bigfish did about it in the end. Only the turn
 * straight after counts: the same words come back to later are a thought
 * had again.
 */
export const withoutRepeats = (thoughts: readonly Thought[]): Thought[] => {
  const kept: Thought[] = [];
  // The turn the last thought kept was last said on.
  let turn = Number.NaN;

  for (const thought of thoughts) {
    const before = kept.at(-1);

    const again =
      before !== undefined &&
      thought.heartbeat === turn + 1 &&
      thought.text === before.text;

    if (!again) {
      kept.push(thought);
    } else if (before.accepted !== 1) {
      const { accepted, action } = thought;
      kept[kept.length - 1] = { ...before, accepted, action };
    }

    turn = thought.heartbeat;
  }

  return kept;
};

/**
 * A day as the diary page shows it: what happened and what Bigfish thought, in
 * order. Where the times are the same, what happened comes first.
 */
export const diaryOf = (
  thoughts: readonly Thought[],
  events: readonly WorldEvent[]
): DiaryEntry[] =>
  [
    ...events.map((event): DiaryEntry => ({
      at: event.at,
      errand: null,
      kind: event.kind,
      link: event.link ?? null,
      mood: null,
      place: null,
      text: event.text,
    })),
    ...thoughts.map((thought): DiaryEntry => ({
      at: thought.at,
      errand: errandOf(thought),
      kind: "thought",
      link: null,
      mood: thought.mood,
      place: thought.place,
      text: thought.text,
    })),
  ].toSorted((first, second) => first.at - second.at);
