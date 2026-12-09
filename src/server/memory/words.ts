import { PLACES, PLACE_IDS } from "../../world/map.ts";

/**
 * Picks out the words that say what a piece of text is about. Memories are
 * matched to what is going on, and kept from piling up on one subject, by
 * these words alone. Nothing here understands the text.
 */

/** Words too common to say what anything is about. */
const DULL = new Set(
  `about after again all also always and any are back because been before
  being but can could day did does doing down each even ever every for from
  get gets going got had has have her here him his how into its just like
  little made make more most much not now off once one only other our out
  over own pikku really said same she should some still such than that the
  their them then there these they thing things this those though time today
  too very was way went were what when where which while who will with would
  yet you your`.split(/\s+/u)
);

const MIN_LETTERS = 3;

const escape = (text: string): string =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/**
 * A place's name counts as one word, the place's ID, however many words are
 * in it. Otherwise "Leafy" and "Patch" would be a pair of subjects that every
 * memory of the Leafy Patch shared.
 */
const PLACE_NAMES = PLACE_IDS.map((id) => {
  const name = PLACES[id].name.replace(/^the /iu, "");
  const hasHan = /[\u4E00-\u9FFF]/u.test(name);

  return {
    id,
    name: new RegExp(
      hasHan ? escape(name) : String.raw`\b${escape(name)}\b`,
      "giu"
    ),
  };
});

/** "leaves" and "leaf" are still two words, but "snacks" and "snack" are one. */
const singular = (word: string): string =>
  word.length > MIN_LETTERS && word.endsWith("s") && !word.endsWith("ss")
    ? word.slice(0, -1)
    : word;

/** The subjects of some text: each word that says something, once, in order. */
export const subjectsOf = (text: string): string[] => {
  let plain = text;

  for (const { id, name } of PLACE_NAMES) {
    plain = plain.replaceAll(name, ` ${id} `);
  }

  const words = plain.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/gu) ?? [];
  const subjects = new Set<string>();

  for (const word of words) {
    if (word.length >= MIN_LETTERS && !DULL.has(word)) {
      subjects.add(singular(word));
    }
  }

  return [...subjects];
};

/** Every two subjects taken together, each pair named the same way round. */
export const pairsOf = (subjects: readonly string[]): string[] => {
  const sorted = subjects.toSorted();
  const pairs: string[] = [];

  for (const [index, first] of sorted.entries()) {
    for (const second of sorted.slice(index + 1)) {
      pairs.push(`${first}+${second}`);
    }
  }

  return pairs;
};
