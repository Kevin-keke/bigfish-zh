/**
 * What Bigfish writes on X, on the phone Bigfish carries: a post of its own, or
 * an answer to someone who wrote to Bigfish there. The world knows nothing of
 * X. It only says what the words may be, how long the writing takes, and
 * how much of it there may be in a day.
 */

import { MINUTE } from "./clock.ts";

/** The most a post may weigh, as X weighs one. */
export const POST_MAX_WEIGHT = 280;

/** How many posts of its own Bigfish may write in a day. */
export const POSTS_PER_DAY = 3;

/**
 * How many answers Bigfish may give in a day. It is far more than the posts,
 * as an answer is asked for by the one who wrote, and a post by nobody.
 */
export const REPLIES_PER_DAY = 100;

/** How long Bigfish leaves between posts of its own, by the island's clock. */
export const POST_REST_MS = 60 * MINUTE;

/**
 * The characters X counts as one: the Latin, Greek, Cyrillic, Hebrew, Arabic
 * and Indic alphabets and what is written with them, and the commonest
 * punctuation. It counts anything else as two.
 */
const LIGHT: readonly (readonly [from: number, to: number])[] = [
  [0x00_00, 0x10_ff],
  [0x20_00, 0x20_0d],
  [0x20_10, 0x20_1f],
  [0x20_32, 0x20_37],
];

const isLight = (point: number): boolean =>
  LIGHT.some(([from, to]) => point >= from && point <= to);

/**
 * How much some words weigh as a post. X counts a picture made of several
 * characters as two, and here each of its characters is counted, so this is
 * never less than X would make it.
 */
export const weighPost = (text: string): number => {
  let weight = 0;

  for (const character of text.normalize("NFC")) {
    weight += isLight(character.codePointAt(0) ?? 0) ? 1 : 2;
  }

  return weight;
};

/** Line breaks, and anything that cannot be printed. */
const GAPS = /[\s\p{Cc}]+/gu;

/**
 * The sign that turns a name into a call to its owner. A post is not to
 * call anyone who has not written first, so the sign goes and the name
 * stays.
 */
const CALLING = /[@＠](?=[\p{L}\p{N}_])/gu;

/**
 * A web address, or anything X would draw as one: it makes a link of any
 * two words with a full stop and no space between them, if the second is
 * the end of an address somewhere. A post with a link in it costs many
 * times what one without does, and could send its reader anywhere.
 */
const ADDRESS = /(?:https?:\/\/|www\.)\S|[\p{L}\p{N}]\.\p{L}{2,}/iu;

/** Words as they may be posted, or why they may not be. */
export type Written =
  | { ok: true; text: string }
  | { ok: false; why: "empty" | "long" | "address" };

/**
 * The words of a post as they would go out: on one line, calling nobody.
 * Words that are empty, too long or carry an address are turned away whole,
 * since a post cut short or changed would be one Bigfish never wrote.
 */
export const tidyPost = (raw: string): Written => {
  const text = raw
    .normalize("NFC")
    .replaceAll(CALLING, "")
    .replaceAll(GAPS, " ")
    .trim();

  if (text === "") {
    return { ok: false, why: "empty" };
  }

  if (ADDRESS.test(text)) {
    return { ok: false, why: "address" };
  }

  return weighPost(text) > POST_MAX_WEIGHT
    ? { ok: false, why: "long" }
    : { ok: true, text };
};

/** A name on X as it is written after the sign: letters, digits, underscores. */
const HANDLE = /^[A-Za-z0-9_]{1,15}$/u;

const SIGN = /^[@＠]/u;

/** A name on X without its sign, or null if it could not be one. */
export const tidyHandle = (raw: string): string | null => {
  const name = raw.trim().replace(SIGN, "");

  return HANDLE.test(name) ? name : null;
};

/** Whether two names on X are one: capitals make no difference there. */
export const sameHandle = (one: string, other: string): boolean =>
  one.toLowerCase() === other.toLowerCase();
