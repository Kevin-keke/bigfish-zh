import type { DiaryEntry } from "../../world/pages.ts";

/**
 * The two parts of a day in the diary. What was on Bigfish's mind is kept
 * apart from the comings and goings, which there are a great many more of.
 */
export const PARTS = ["thoughts", "events"] as const;

export type Part = (typeof PARTS)[number];

export const PART_LABELS: Readonly<Record<Part, string>> = {
  events: "事件",
  thoughts: "想法",
};

/**
 * What is Bigfish's own: what Bigfish thought and said, what came of an idea
 * at the old computer or the workbench, and what Bigfish wrote on X.
 */
const OF_THE_MIND: ReadonlySet<DiaryEntry["kind"]> = new Set([
  "thought",
  "said",
  "read",
  "made",
  "posted",
]);

/**
 * The lines of a day that belong to one part of it. Everything that
 * happened is an event, so what Bigfish said, read, made and posted is in
 * both.
 */
export const partOf = (
  entries: readonly DiaryEntry[],
  part: Part
): DiaryEntry[] =>
  entries.filter((entry) =>
    part === "thoughts" ? OF_THE_MIND.has(entry.kind) : entry.kind !== "thought"
  );
