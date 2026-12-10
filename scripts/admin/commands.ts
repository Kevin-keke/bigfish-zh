import type { Json, JsonObject } from "../../src/server/json.ts";
import { isObject, isText, readJson } from "../../src/server/json.ts";
import type {
  AdminGifts,
  AdminPage,
  GiftRemoval,
  HappeningAnswer,
  LookBack,
} from "../../src/world/admin.ts";
import {
  ADMIN_GIFTS_MOST,
  HAPPENING_MAX_LENGTH,
  LOOK_BACK_MOST_HOURS,
} from "../../src/world/admin.ts";
import type { Layout } from "./report.ts";
import {
  reportGifts,
  reportLookBack,
  reportRemoval,
  reportStatus,
} from "./report.ts";
import type { Target } from "./target.ts";

/**
 * The admin commands: what each asks a Bigfish for, and what it makes of the
 * answer. Each is one of the admin requests, carrying the secret.
 */

export const COMMANDS = [
  "status",
  "gifts",
  "remove-gift",
  "pause",
  "resume",
  "happen",
  "test-alert",
  "look-back",
] as const;

export type Command = (typeof COMMANDS)[number];

const KNOWN = new Set<string>(COMMANDS);

export const isCommand = (name: string | undefined): name is Command =>
  name !== undefined && KNOWN.has(name);

/** What a command is given to work with. */
export interface Context {
  target: Target;
  /** What sends the requests. Tests give a pretend one. */
  send: typeof fetch;
  /** The time zone to give real times in. The machine's own, if not given. */
  zone?: string;
}

/** What came of a command. */
export interface Outcome {
  ok: boolean;
  /** What to tell whoever asked, in lines. */
  said: string;
  /** What the Bigfish answered, as it came, if it answered in JSON. */
  answer?: Json;
}

/** How long a Bigfish is given to answer. A removal may wait for a turn to end. */
const ANSWER_LIMIT_MS = 120_000;

interface Asking {
  path: string;
  /** What to send. A request that sends nothing, and is not a post, reads. */
  body?: JsonObject;
  post?: boolean;
}

interface Reply {
  status: number;
  /** What was answered, as it came. */
  text: string;
  /** The same as JSON, if it is JSON. */
  body: Json | undefined;
}

const layoutOf = (context: Context): Layout => ({
  origin: context.target.origin,
  zone: context.zone,
});

const ask = async (context: Context, asking: Asking): Promise<Reply> => {
  const sends = asking.post === true || asking.body !== undefined;

  const response = await context.send(
    `${context.target.origin}/api/admin${asking.path}`,
    {
      body: asking.body === undefined ? undefined : JSON.stringify(asking.body),
      headers: { Authorization: `Bearer ${context.target.secret}` },
      method: sends ? "POST" : "GET",
      signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
    }
  );

  const text = await response.text();

  return { body: readJson(text), status: response.status, text };
};

const UNAUTHORIZED = 401;
const NOT_FOUND = 404;

/** Why a Bigfish would not answer, for the reasons any request can meet. */
const refusalOf = (reply: Reply, context: Context): string => {
  const { origin } = context.target;

  if (reply.status === UNAUTHORIZED) {
    return `${origin} did not take the admin secret. Check that it is that Bigfish's own.`;
  }

  if (reply.status === NOT_FOUND) {
    return `${origin} has no admin requests: no admin secret is set there, or it is not a Bigfish.`;
  }

  return `${origin} answered ${reply.status}.`;
};

/** An answer that says no, and why. */
const whyNot = (body: Json | undefined): string | null =>
  isObject(body) && body.ok === false && isText(body.why) ? body.why : null;

const isOk = (reply: Reply): boolean =>
  reply.status >= 200 && reply.status < 300 && isObject(reply.body);

const showStatus = async (
  context: Context,
  asking: Asking
): Promise<Outcome> => {
  const reply = await ask(context, asking);

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  // SAFETY: this is our own server's answer, and it builds the page as the
  // same `AdminPage`, from `src/world/admin.ts`.
  const page = JSON.parse(reply.text) as AdminPage;

  return {
    answer: reply.body,
    ok: true,
    said: reportStatus(page, layoutOf(context)),
  };
};

/** How many gifts were asked for, if it is a number that can be. */
const limitOf = (asked: string | undefined): number | null => {
  const limit = Number(asked);

  return Number.isInteger(limit) && limit > 0 && limit <= ADMIN_GIFTS_MOST
    ? limit
    : null;
};

const showGifts = async (
  context: Context,
  asked: string | undefined
): Promise<Outcome> => {
  const limit = limitOf(asked);

  if (asked !== undefined && limit === null) {
    return {
      ok: false,
      said: `--limit is a whole number from 1 to ${ADMIN_GIFTS_MOST}.`,
    };
  }

  const reply = await ask(context, {
    path: limit === null ? "/gifts" : `/gifts?limit=${limit}`,
  });

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  // SAFETY: our own server's answer, built as `AdminGifts`.
  const gifts = JSON.parse(reply.text) as AdminGifts;

  return {
    answer: reply.body,
    ok: true,
    said: reportGifts(gifts, layoutOf(context)),
  };
};

const NOT_REMOVED: ReadonlyMap<string, string> = new Map([
  [
    "refused",
    "That was turned away at the door, so nothing of it is on the island to remove.",
  ],
  ["removed", "That gift has already been removed."],
  ["unknown", "No gift has that ID. `gifts` lists them with their IDs."],
]);

const removeGift = async (
  context: Context,
  id: string | undefined
): Promise<Outcome> => {
  if (id === undefined || id.trim() === "") {
    return {
      ok: false,
      said: "Say which gift, by its ID. `gifts` lists them with their IDs.",
    };
  }

  const reply = await ask(context, {
    body: { id: id.trim() },
    path: "/gifts/remove",
  });

  const why = whyNot(reply.body);

  if (why !== null) {
    return {
      answer: reply.body,
      ok: false,
      said: NOT_REMOVED.get(why) ?? `The gift was not removed: ${why}.`,
    };
  }

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  // SAFETY: our own server's answer, built as `GiftRemoval`, and not the
  // kind that says no, which was dealt with above.
  const removal = JSON.parse(reply.text) as Extract<GiftRemoval, { ok: true }>;

  return {
    answer: reply.body,
    ok: true,
    said: reportRemoval(removal.gift, removal.lines, layoutOf(context)),
  };
};

const NOT_HAPPENED: ReadonlyMap<string, string> = new Map([
  ["empty", "Say what happens, in a sentence."],
  [
    "long",
    `That is too long. Say what happens in ${HAPPENING_MAX_LENGTH} characters or fewer.`,
  ],
  ["unfit", "That is not something that can happen on the island."],
]);

const happen = async (context: Context, text: string): Promise<Outcome> => {
  const reply = await ask(context, { body: { text }, path: "/event" });
  const why = whyNot(reply.body);

  if (why !== null) {
    return {
      answer: reply.body,
      ok: false,
      said: NOT_HAPPENED.get(why) ?? `Nothing happened: ${why}.`,
    };
  }

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  // SAFETY: our own server's answer, built as `HappeningAnswer`, and not
  // the kind that says no, which was dealt with above.
  const kept = JSON.parse(reply.text) as Extract<HappeningAnswer, { ok: true }>;

  return {
    answer: reply.body,
    ok: true,
    said: `It happened at ${context.target.origin}, and Bigfish is told at the next turn: “${kept.text}”`,
  };
};

const NOT_TOLD: ReadonlyMap<string, string> = new Map([
  [
    "off",
    "has nowhere to send word: ALERT_WEBHOOK_URL is not set there, or is not an HTTPS address.",
  ],
  [
    "unsent",
    "could not send it: the address set as ALERT_WEBHOOK_URL did not take it.",
  ],
]);

const testAlert = async (context: Context): Promise<Outcome> => {
  const { origin } = context.target;
  const reply = await ask(context, { path: "/alert", post: true });
  const why = whyNot(reply.body);

  if (why !== null) {
    return {
      answer: reply.body,
      ok: false,
      said: `${origin} ${NOT_TOLD.get(why) ?? `did not send it: ${why}.`}`,
    };
  }

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  return {
    answer: reply.body,
    ok: true,
    said: `${origin} sent a test line to where word of trouble goes. Check that it arrived.`,
  };
};

const NOT_LOOKED: ReadonlyMap<string, string> = new Map([
  [
    "hours",
    `Say how many hours before the sign-in to read back over: a whole number, from 1 to ${LOOK_BACK_MOST_HOURS}.`,
  ],
  ["off", "is not signed in to X, so there is nothing to read back over."],
]);

const lookBack = async (
  context: Context,
  hours: string | undefined
): Promise<Outcome> => {
  const { origin } = context.target;

  // What is no number is sent as none, and is turned away as a wrong one is.
  const reply = await ask(context, {
    body: { hours: Number(hours ?? "") },
    path: "/x/look-back",
  });

  const why = whyNot(reply.body);

  if (why !== null) {
    const said = NOT_LOOKED.get(why) ?? `will not look back: ${why}.`;

    return {
      answer: reply.body,
      ok: false,
      said: why === "hours" ? said : `${origin} ${said}`,
    };
  }

  if (!isOk(reply)) {
    return { ok: false, said: refusalOf(reply, context) };
  }

  // SAFETY: our own server's answer, built as `LookBack`, and not the kind
  // that says no, which was dealt with above.
  const agreed = JSON.parse(reply.text) as Extract<LookBack, { ok: true }>;

  return {
    answer: reply.body,
    ok: true,
    said: reportLookBack(agreed, layoutOf(context)),
  };
};

/** What was asked for on the command line, after the command's name. */
export interface Asks {
  /** The words that follow the command. */
  words: readonly string[];
  /** What `--limit` was given, if it was. */
  limit: string | undefined;
}

/**
 * Runs one command against a Bigfish. A Bigfish that cannot be reached is an
 * outcome like any other, said in a line.
 */
export const run = async (
  command: Command,
  asks: Asks,
  context: Context
): Promise<Outcome> => {
  try {
    switch (command) {
      case "status": {
        return await showStatus(context, { path: "" });
      }

      case "pause": {
        return await showStatus(context, { path: "/pause", post: true });
      }

      case "resume": {
        return await showStatus(context, { path: "/resume", post: true });
      }

      case "gifts": {
        return await showGifts(context, asks.limit);
      }

      case "remove-gift": {
        return await removeGift(context, asks.words[0]);
      }

      case "test-alert": {
        return await testAlert(context);
      }

      case "look-back": {
        return await lookBack(context, asks.words[0]);
      }

      default: {
        return await happen(context, asks.words.join(" "));
      }
    }
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);

    return {
      ok: false,
      // What fails to send a request may say what it was sending.
      said: `${context.target.origin} could not be reached: ${cause.replaceAll(context.target.secret, "(the admin secret)")}`,
    };
  }
};
