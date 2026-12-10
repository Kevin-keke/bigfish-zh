import { TAU } from "../scene/maths.ts";
import { pitchOf } from "./radio.ts";
import type { Key } from "./radio.ts";
import { RATE, fitted, samplesIn } from "./samples.ts";
import type { Random, Sound } from "./samples.ts";

/**
 * The two machines on the island, and the little noises they make: the
 * phone Bigfish writes on, and the old computer at the Cafe. Like the rest of
 * the island's sounds they are made here and not recorded. Each is a few
 * soft notes with quiet between them, the same every time, and starts and
 * ends on nothing so that it goes round without a join.
 *
 * Both keep to the same five notes, which sit well together in any order,
 * so neither ever plays a tune or a wrong note. The phone has the higher
 * ones and the old computer the lower.
 */

/** How a machine's notes sound. */
interface Beeper {
  /** How long a note takes to come in, in seconds. */
  rises: number;
  /** How long it stays as loud as it gets. */
  held: number;
  /** How quickly it dies away after that. */
  fades: number;
  /** How long its pitch takes to get where it is going. */
  slides: number;
  /** The pitches over a note's own that are in it: how many times, and how much. */
  overtones: readonly (readonly [times: number, level: number])[];
}

/** The phone: small and glassy, each note gone almost as soon as it comes. */
const HANDSET: Beeper = {
  fades: 0.045,
  held: 0,
  overtones: [[2, 0.12]],
  rises: 0.005,
  slides: 0.03,
};

/**
 * The old computer: lower, and a little hollow, as a beeper inside a putty
 * case is. Its notes are short enough for a run of them to be told apart.
 */
const CASE: Beeper = {
  fades: 0.04,
  held: 0.025,
  overtones: [
    [3, 0.2],
    [5, 0.06],
  ],
  rises: 0.006,
  slides: 0.06,
};

/** One note of a machine's. */
interface Bleep {
  /** When it starts, in seconds. */
  at: number;
  /** The note it ends on. */
  key: Key;
  /**
   * How far off that note it starts, in half steps: under it for a bleep,
   * which slides up, and over it for a bloop, which falls.
   */
  slide: number;
  level: number;
}

/** How many times over a note is left to die away before it is let go. */
const DIES_IN = 8;

/** Writes one note: come in quickly, slid to its pitch, and dying away. */
const bleep = (sheet: Float32Array, voice: Beeper, note: Bleep): void => {
  const start = samplesIn(note.at);
  const lasts = samplesIn(voice.rises + voice.held + voice.fades * DIES_IN);
  const to = pitchOf(note.key);
  const from = pitchOf(note.key + note.slide);
  let turned = 0;

  for (
    let index = 0;
    index < lasts && start + index < sheet.length;
    index += 1
  ) {
    const seconds = index / RATE;
    const through = Math.min(1, seconds / voice.slides);
    turned += (TAU * from * (to / from) ** through) / RATE;

    const swelling =
      Math.min(1, seconds / voice.rises) *
      Math.exp(-Math.max(0, seconds - voice.rises - voice.held) / voice.fades);

    let sample = Math.sin(turned);

    for (const [times, level] of voice.overtones) {
      sample += level * Math.sin(turned * times);
    }

    sheet[start + index] =
      (sheet[start + index] ?? 0) + sample * swelling * note.level;
  }
};

/**
 * Bigfish has no thumbs, and writes with a prod of the nose every so often.
 * This is how often, in seconds, and it is the pace `scene/pikku.ts` has
 * the head come down at.
 */
export const PROD_EVERY = 0.9;

/**
 * What Bigfish writes: the note each prod of the nose sounds, or null for a
 * prod that is thought about and not made.
 */
export const PRODS: readonly (Key | null)[] = [
  79,
  81,
  79,
  83,
  null,
  76,
  79,
  81,
  null,
  null,
  83,
  81,
  79,
  76,
  79,
  null,
  81,
  83,
  79,
  null,
];

/** How long the phone runs before it comes round again, in seconds. */
export const PHONE_SECONDS = PRODS.length * PROD_EVERY;

/**
 * The prods the phone answers, as it does when a word is done: a lower
 * note that falls, a moment after the prod. Each has a prod not made after
 * it, so the answer has the quiet to itself.
 */
export const ANSWERED: ReadonlySet<number> = new Set([7, 18]);
const ANSWER: Key = 74;
const ANSWER_AFTER = 0.16;
const ANSWER_LEVEL = 0.7;

/** A prod's note comes up from this far under it, and an answer falls this far. */
const UP_TO = -1.5;
const DOWN_TO = 4;

/** The first prod comes this long after the start, which is on nothing. */
const FIRST_PROD = 0.15;

/** How far from its moment a prod may come, in seconds, and how soft it may be. */
const PROD_STRAYS = 0.02;
const SOFTEST_PROD = 0.75;

/**
 * Bigfish writing on the phone: a soft note for each prod of the nose, and
 * now and then the phone's own lower one after it. Bigfish is in the middle
 * of the picture, so both ears hear the same.
 */
export const phone = (random: Random): Sound => {
  const sheet = new Float32Array(samplesIn(PHONE_SECONDS));

  for (const [prod, key] of PRODS.entries()) {
    if (key !== null) {
      const at =
        FIRST_PROD + prod * PROD_EVERY + (random() * 2 - 1) * PROD_STRAYS;

      bleep(sheet, HANDSET, {
        at,
        key,
        level: SOFTEST_PROD + (1 - SOFTEST_PROD) * random(),
        slide: UP_TO,
      });

      if (ANSWERED.has(prod)) {
        bleep(sheet, HANDSET, {
          at: at + ANSWER_AFTER,
          key: ANSWER,
          level: ANSWER_LEVEL,
          slide: DOWN_TO,
        });
      }
    }
  }

  return fitted(sheet, sheet);
};

/** One thing the old computer says. */
export interface Saying {
  /** When it starts, in seconds. */
  at: number;
  keys: readonly Key[];
  /** How long after one note the next comes. */
  every: number;
  /** How far off its note each one starts, in half steps. */
  slide: number;
  level: number;
}

/** How close together its notes come while it works, and when it has something. */
const WORKING = 0.085;
const TELLING = 0.2;

/** A run of notes is many at once, so each is kept under one on its own. */
const IN_A_RUN = 0.6;

/**
 * What the old computer says while Bigfish looks something up: a run of
 * quick notes as it works, a bleep or a bloop when it has something, and a
 * good few seconds of quiet between.
 */
export const SAYINGS: readonly Saying[] = [
  {
    at: 0.5,
    every: WORKING,
    keys: [67, 71, 74, 69, 64, 71],
    level: IN_A_RUN,
    slide: 0,
  },
  { at: 3.9, every: TELLING, keys: [74, 71], level: 0.9, slide: -2 },
  { at: 4.3, every: TELLING, keys: [67], level: 1, slide: 5 },
  {
    at: 7.6,
    every: WORKING,
    keys: [69, 74, 71, 67, 69],
    level: IN_A_RUN,
    slide: 0,
  },
  { at: 10.9, every: TELLING, keys: [62], level: 1, slide: 7 },
  {
    at: 13.8,
    every: WORKING,
    keys: [71, 67, 74, 64, 69, 71, 67],
    level: IN_A_RUN,
    slide: 0,
  },
  { at: 17.3, every: TELLING, keys: [67, 71, 74], level: 0.9, slide: -2 },
];

/** How long the old computer runs before it comes round again, in seconds. */
export const COMPUTER_SECONDS = 21;

/** No two notes are quite as loud as each other: each is down by up to this. */
const NOTE_STRAYS = 0.15;

/**
 * The old computer at work. It is in front of Bigfish, which is the middle of
 * the picture, so both ears hear the same.
 */
export const computer = (random: Random): Sound => {
  const sheet = new Float32Array(samplesIn(COMPUTER_SECONDS));

  for (const saying of SAYINGS) {
    for (const [index, key] of saying.keys.entries()) {
      bleep(sheet, CASE, {
        at: saying.at + index * saying.every,
        key,
        level: saying.level * (1 - NOTE_STRAYS * random()),
        slide: saying.slide,
      });
    }
  }

  return fitted(sheet, sheet);
};
