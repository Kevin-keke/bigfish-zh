import { subjectsOf } from "./words.ts";

/**
 * What Bigfish has been curious about. Each thing Bigfish reads adds to the
 * subjects it was about, and so does each night's going over of what Bigfish
 * thought about, made and was given. Every subject fades with the days, so
 * the list follows what Bigfish has actually been taken up with, and one that
 * keeps coming up fades slowly. It is offered to the mind as a nudge. What
 * to look up or make is still Bigfish's choice.
 */

export interface Interest {
  subject: string;
  /** How keen Bigfish was on the day it was last added to. */
  weight: number;
  touchedOn: number;
  /** How many different days it has come up on. */
  days: number;
  /** The last day it came up on. */
  fedOn: number;
}

/** A subject loses half its pull in this many days. */
export const INTEREST_HALF_LIFE_DAYS = 3;

/** A subject that has come up on this many days is one Bigfish keeps. */
export const DAYS_TO_LAST = 4;

/** A subject Bigfish keeps loses half its pull in this many days. */
export const LASTING_HALF_LIFE_DAYS = 30;

/** How many subjects are taken from one night's going over of the day. */
export const SUBJECTS_PER_SLEEP = 4;

/** How many subjects are kept at most. */
export const INTEREST_SLOTS = 24;

/** A subject fainter than this is dropped. */
const FORGET_BELOW = 0.05;

/** No subject grows past this, however often it comes up. */
const WEIGHT_CEILING = 4;
const SUBJECT_MAX_LENGTH = 24;
const SUBJECT_MAX_WORDS = 2;

/** Whether a subject is one Bigfish keeps coming back to. */
export const isLasting = (interest: Interest): boolean =>
  interest.days >= DAYS_TO_LAST;

/** How keen Bigfish is on a subject on a given day. */
export const weightOn = (interest: Interest, day: number): number => {
  const halfLife = isLasting(interest)
    ? LASTING_HALF_LIFE_DAYS
    : INTEREST_HALF_LIFE_DAYS;

  return (
    interest.weight * 0.5 ** (Math.max(0, day - interest.touchedOn) / halfLife)
  );
};

/**
 * A subject as it is kept: lower-case words of letters only, or null if
 * nothing usable is left. Subjects come from a model that has read the web,
 * so nothing is taken on trust.
 */
export const tidySubject = (text: string): string | null => {
  const bare = text
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}]+$/u, "");

  // Anything but words is not a subject: an address, say, or a sum.
  if (!/^[\p{L}\s-]+$/u.test(bare)) {
    return null;
  }

  const subject = bare.split(/\s+/u).slice(0, SUBJECT_MAX_WORDS).join(" ");

  return subject.length >= 3 && subject.length <= SUBJECT_MAX_LENGTH
    ? subject
    : null;
};

/**
 * The subjects a night's going over of the day may add to: each tidied, and
 * kept only if the day's own diary has every word of it. The model that
 * names them is not taken at its word, so a subject the day never touched
 * cannot be given to Bigfish as an interest.
 */
export const takenFrom = (
  subjects: readonly string[],
  diary: string
): string[] => {
  const said = new Set(subjectsOf(diary));
  const taken = new Set<string>();

  for (const text of subjects) {
    const subject = tidySubject(text);
    const words = subject === null ? [] : subjectsOf(subject);

    if (
      subject !== null &&
      words.length > 0 &&
      words.every((word) => said.has(word))
    ) {
      taken.add(subject);
    }
  }

  return [...taken].slice(0, SUBJECTS_PER_SLEEP);
};

/**
 * Adds to the pull of each subject, and lets go of the faintest. A subject
 * counts one more day the first time it comes up on a day, and no more than
 * one however often it comes up after that.
 */
export const feed = (
  interests: readonly Interest[],
  subjects: readonly string[],
  day: number,
  by = 1
): Interest[] => {
  const held = new Map<string, Interest>();

  // One that has faded away is gone, and starts afresh if it comes up again.
  for (const interest of interests) {
    const weight = weightOn(interest, day);

    if (weight >= FORGET_BELOW) {
      held.set(interest.subject, { ...interest, touchedOn: day, weight });
    }
  }

  for (const subject of new Set(subjects)) {
    const before = held.get(subject);
    const isNewDay = before === undefined || before.fedOn !== day;

    held.set(subject, {
      days: (before?.days ?? 0) + (isNewDay ? 1 : 0),
      fedOn: day,
      subject,
      touchedOn: day,
      weight: Math.min(WEIGHT_CEILING, (before?.weight ?? 0) + by),
    });
  }

  return [...held.values()]
    .toSorted((first, second) => second.weight - first.weight)
    .slice(0, INTEREST_SLOTS);
};

/** The subjects Bigfish is keenest on today, keenest first. */
export const keenest = (
  interests: readonly Interest[],
  day: number,
  limit: number
): string[] =>
  interests
    .flatMap((interest) => {
      const weight = weightOn(interest, day);

      return weight >= FORGET_BELOW
        ? [{ subject: interest.subject, weight }]
        : [];
    })
    .toSorted((first, second) => second.weight - first.weight)
    .slice(0, limit)
    .map((interest) => interest.subject);

/** The subjects Bigfish keeps coming back to, the keenest today first. */
export const lastingOf = (
  interests: readonly Interest[],
  day: number,
  limit: number
): string[] => keenest(interests.filter(isLasting), day, limit);
