import type { MadeThing } from "../../world/pages.ts";

/** What Bigfish set out to make, in a line. */
export const describeMade = (thing: MadeThing): string =>
  `Bigfish 想做「${thing.what}」。`;

/**
 * How many things there are, in a line. Where there are more than the page
 * was sent, it says how many of them are shown.
 */
export const countMade = (count: number, shown: number = count): string => {
  if (count === 1) {
    return "目前有一件。";
  }

  return shown < count
    ? `目前有 ${count} 件。这里展示最新的 ${shown} 件。`
    : `目前有 ${count} 件。`;
};
