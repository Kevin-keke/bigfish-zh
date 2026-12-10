import { MINUTE, describeSpan } from "../world/clock.ts";
import { clip } from "./text.ts";

/**
 * The watch kept over Bigfish for whoever runs it. To a visitor, a Bigfish that
 * has stopped looks like a Bigfish having a quiet day, so the world says when
 * something is wrong: every few minutes it is asked how it is, and when the
 * answer changes it sends word to an address its keeper has set.
 *
 * The asking is done by the Worker's cron, which is no part of the loop it
 * watches, so that a loop that has stopped cannot keep quiet about it.
 */

/** What can be wrong, worst first. */
export const TROUBLES = ["stalled", "mind", "spent"] as const;

export type Trouble = (typeof TROUBLES)[number];

const KNOWN = new Set<string>(TROUBLES);

export const isTrouble = (name: string): name is Trouble => KNOWN.has(name);

/** How the world is, as far as the watch needs to know. */
export interface Vitals {
  /** How far past due the next heartbeat is, in real milliseconds. */
  overdueMs: number;
  /** How many turns in a row have gone wrong. */
  failures: number;
  /** What the latest of them said was wrong, if it said. */
  error: string | null;
  /** Whether the day's money is spent, and Bigfish in bed for it. */
  spent: boolean;
  /** The most that may be spent in a day, in dollars, if there is a limit. */
  budget: number | null;
}

/**
 * This many turns going wrong one after another is trouble. Fewer is
 * weather: a turn fails now and then, and the next is tried after a wait
 * that doubles each time, so the fifth failure comes more than a minute
 * after the first.
 */
export const FAILURES_TOLD = 5;

/**
 * A heartbeat this far past due has stopped. A turn takes seconds, and the
 * longest wait there is between two of them is set as a time still to
 * come, which is never past due.
 */
export const STALLED_MS = 10 * MINUTE;

/** What is wrong with a world, or null if nothing is. The worst comes first. */
export const troubleOf = ({
  overdueMs,
  failures,
  spent,
}: Vitals): Trouble | null => {
  if (overdueMs >= STALLED_MS) {
    return "stalled";
  }

  if (failures >= FAILURES_TOLD) {
    return "mind";
  }

  return spent ? "spent" : null;
};

/** The most of a turn's own account of what went wrong that is passed on. */
const ERROR_MAX_LENGTH = 200;

const WORDS: Readonly<Record<Trouble, (vitals: Vitals) => string>> = {
  mind: ({ failures, error }) => {
    const said =
      error === null
        ? ""
        : ` The last one said: ${clip(error, ERROR_MAX_LENGTH)}`;

    return `Bigfish's mind has failed ${failures} turns in a row, so Bigfish is doing nothing.${said}`;
  },
  spent: ({ budget }) => {
    const money = budget === null ? "money" : `$${budget.toFixed(2)}`;

    return `Bigfish has spent the day's ${money}, and stays in bed until the first waking after the spending day ends, at midnight UTC.`;
  },
  stalled: ({ overdueMs }) =>
    `Bigfish's heartbeat is ${describeSpan(overdueMs)} overdue. Nothing on the island is moving.`,
};

/** What is wrong, in a sentence or two for whoever looks after Bigfish. */
export const describeTrouble = (trouble: Trouble, vitals: Vitals): string =>
  WORDS[trouble](vitals);

/** What is sent once nothing is wrong any more. */
export const WELL = "Bigfish is well again.";

/** What is sent when the keeper asks to see that word gets through. */
export const TEST_LINE =
  "This is a test from Bigfish. Word of trouble will come here.";

/**
 * The address word is sent to, if one is set and it is one to send to: a
 * whole address that is reached over HTTPS.
 */
export const readWebhook = (value: string | undefined): URL | null => {
  if (value === undefined || !URL.canParse(value)) {
    return null;
  }

  const address = new URL(value);

  return address.protocol === "https:" ? address : null;
};

/** What sends a line to whoever looks after Bigfish, and says if it got there. */
export type Teller = (line: string) => Promise<boolean>;

/** What the cron sends when the world cannot be asked how it is at all. */
export const describeSilence = (why: string): string =>
  `Bigfish's world did not answer when asked how it is, so nothing on the island is moving. It said: ${clip(why, ERROR_MAX_LENGTH)}`;

/** Asks the world to look itself over, and answers what went wrong if it could not be asked. */
const failureOf = async (look: () => Promise<void>): Promise<string | null> => {
  try {
    await look();

    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

/**
 * The cron's part: has the world look itself over, and says so itself when
 * the world cannot be asked, which the world has no way to say. A world
 * that is restarting when it is asked, as after a deploy, is asked once
 * more before anything is said.
 *
 * The cron has nowhere to keep a note of what it has said, so it says this
 * at every look until the world answers.
 */
export const lookIn = async (
  look: () => Promise<void>,
  teller: Teller | null
): Promise<void> => {
  const why = (await failureOf(look)) === null ? null : await failureOf(look);

  if (why === null) {
    return;
  }

  // Put where the platform's own logs will have it, told or not.
  console.error(`The world did not answer the watch: ${why}`);
  await teller?.(describeSilence(why));
};

/** How long the address is given to take a line. */
const TELL_LIMIT_MS = 10_000;

/**
 * Sends a line to an address, as JSON with the line under `text`. That is
 * what an incoming webhook in Slack takes, and most other places a line
 * can be sent take the same, Discord among them at an address ending in
 * `/slack`. It answers whether the line was taken.
 */
export const tell = async (
  to: URL,
  line: string,
  send: typeof fetch
): Promise<boolean> => {
  try {
    const response = await send(to, {
      body: JSON.stringify({ text: line }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(TELL_LIMIT_MS),
    });

    return response.ok;
  } catch {
    return false;
  }
};

/**
 * What sends word to the address that is set, or null if none is, or the
 * one that is set is not one to send to.
 */
export const tellerFor = (
  value: string | undefined,
  send: typeof fetch
): Teller | null => {
  const to = readWebhook(value);

  return to === null ? null : async (line) => await tell(to, line, send);
};
