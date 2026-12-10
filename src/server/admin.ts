import type { SpendDay } from "../world/admin.ts";
import { HAPPENING_MAX_LENGTH } from "../world/admin.ts";
import type { WorldEvent } from "../world/world.ts";
import { oneLine } from "./text.ts";

/**
 * The admin page's rules: who may use it, what may be made to happen, and
 * how the days' spending is laid out.
 */

/**
 * A secret shorter than this is treated as none at all, so that a guessable
 * one cannot open the page.
 */
export const SECRET_MIN_LENGTH = 16;

/** Whether the admin page is there, and whether this request may use it. */
export type Access = "off" | "denied" | "allowed";

const BEARER = /^Bearer (?<given>.+)$/u;

const digest = async (text: string): Promise<Uint8Array> =>
  new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  );

/**
 * Checks the secret a request carries. Both are hashed first, so that how
 * long the comparison takes says nothing about how close a guess was.
 */
export const accessFor = async (
  authorization: string | null,
  secret: string | undefined
): Promise<Access> => {
  if (secret === undefined || secret.length < SECRET_MIN_LENGTH) {
    return "off";
  }

  const given = BEARER.exec(authorization ?? "")?.groups?.given;

  if (given === undefined) {
    return "denied";
  }

  const [mine, theirs] = await Promise.all([digest(secret), digest(given)]);
  // Every byte is looked at, wherever the first difference is.
  let different = 0;

  for (const [index, byte] of mine.entries()) {
    different += byte === theirs[index] ? 0 : 1;
  }

  return different === 0 ? "allowed" : "denied";
};

/** What an admin asked to happen, as one line, or why it cannot happen. */
export type Tidied =
  | { ok: true; line: string }
  | { ok: false; why: "empty" | "long" };

/**
 * What an admin asked to happen, as one line. One that runs long is turned
 * away whole: cut short, it would be something its admin never wrote.
 */
export const tidyHappening = (text: string): Tidied => {
  const line = oneLine(text);

  if (line === "") {
    return { ok: false, why: "empty" };
  }

  return line.length > HAPPENING_MAX_LENGTH
    ? { ok: false, why: "long" }
    : { line, ok: true };
};

/** Something an admin made happen, as Bigfish and viewers are told it. */
export const happening = (text: string, at: number): WorldEvent => ({
  at,
  kind: "happened",
  text,
});

/** One kind of spending on one real day, as SQLite hands it over. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type SpendRow = {
  day_start: number;
  kind: "mind" | "sleep" | "reading" | "gifts" | "making";
  dollars: number;
  calls: number;
};

const emptyDay = (dayStart: number): SpendDay => ({
  dayStart,
  gifts: 0,
  making: 0,
  mind: 0,
  reading: 0,
  sleep: 0,
  total: 0,
  turns: 0,
});

/** Lays the spending out a day at a time, newest first. */
export const spendDays = (rows: readonly SpendRow[]): SpendDay[] => {
  const days = new Map<number, SpendDay>();

  for (const row of rows) {
    const day = days.get(row.day_start) ?? emptyDay(row.day_start);
    day[row.kind] += row.dollars;
    day.total += row.dollars;
    day.turns += row.kind === "mind" ? row.calls : 0;
    days.set(row.day_start, day);
  }

  return [...days.values()].toSorted(
    (first, second) => second.dayStart - first.dayStart
  );
};
