import { LOOK_BACK_MOST_HOURS } from "../world/admin.ts";
import type { XSeen } from "../world/admin.ts";
import { tidyWords } from "../world/gifts.ts";
import { sameHandle, tidyHandle } from "../world/posts.ts";
import type { WorldEvent } from "../world/world.ts";
import { clip } from "./text.ts";
import type { Mentioned, Tokens, XAccount } from "./x-api.ts";

/**
 * The rules for Bigfish's name on X: what is kept about it, which of the
 * things written to Bigfish there are taken in, and how what happens there is
 * told on the island.
 *
 * What a stranger writes on X is treated as a note in the letterbox is. It
 * is tidied here, then checked and judged as a note is, and only then told
 * to Bigfish, between marks it cannot hold.
 */

/** A sign-in that has been begun at X and not yet finished. */
export interface SigningIn {
  /** The ticket X sends back, which shows the answer is to this sign-in. */
  state: string;
  /** The secret X was shown the hash of. */
  verifier: string;
  redirect: string;
  /** The real time after which it is too late to finish. */
  until: number;
}

/** What is kept about Bigfish's name on X. */
export interface XState {
  signingIn: SigningIn | null;
  /** Who Bigfish is signed in as, and since what real time. */
  account: (XAccount & { since: number }) | null;
  tokens: Tokens | null;
  /** The newest thing written to Bigfish that has been read. */
  sinceId: string | null;
  /** The real time X was last asked what has been written to Bigfish. */
  askedAt: number;
  /**
   * The real time to read back to, when an admin has asked for what was
   * written before the sign-in to be read. It is read once, the next time
   * X is asked, and is null the rest of the time.
   */
  backTo: number | null;
  /**
   * What went wrong the last time asking X for something went wrong, and
   * the real time it did. It is kept until Bigfish is signed in or out again.
   */
  trouble: XSeen["trouble"];
}

export const NO_X: XState = {
  account: null,
  askedAt: 0,
  backTo: null,
  signingIn: null,
  sinceId: null,
  tokens: null,
  trouble: null,
};

const REAL_MINUTE_MS = 60_000;
const REAL_HOUR_MS = 60 * REAL_MINUTE_MS;

/** How long a sign-in may take, from being begun to X sending word back. */
export const SIGN_IN_MS = 10 * REAL_MINUTE_MS;

/** Tokens are renewed when they have less than this left. */
export const RENEW_WITHIN_MS = 5 * REAL_MINUTE_MS;

/** How often X is asked what has been written to Bigfish, in real time. */
export const MENTIONS_EVERY_MS = 15 * REAL_MINUTE_MS;

/** How many posts are asked for at a time. */
export const MENTIONS_ASKED = 10;

/**
 * The most posts that are read in a real day. X charges for each one it
 * hands over, so past this nothing more is asked for until the next day. It
 * is twice the answers Bigfish may give in one, as a good part of what names
 * Bigfish is let go at the door or by the judge.
 */
export const MENTIONS_READ_PER_DAY = 200;

/** How many things one person may have taken in, in a real day. */
export const MENTIONS_PER_AUTHOR = 2;

/**
 * How many things may be waiting to be looked at or answered at once: as
 * many as one asking of X brings.
 */
export const MENTIONS_WAITING = 10;

/** How long a thing waits for an answer before it is let go, in real time. */
export const MENTION_WAITS_MS = 24 * REAL_HOUR_MS;

/** How many times a thing is looked at, if looking at it goes wrong. */
export const MENTION_ATTEMPTS = 2;

/** How long before one that went wrong is looked at again, in real time. */
export const MENTION_RETRY_MS = 10 * REAL_MINUTE_MS;

/** The most of what someone wrote that is kept. */
export const MENTION_MAX_LENGTH = 280;

/** How long what was written to Bigfish is kept once it is done with, in real days. */
export const MENTIONS_KEPT_DAYS = 30;

/** What an app at X is set up with, as the settings give it. */
export interface XSettings {
  clientId: string;
  clientSecret: string;
  /** The one name Bigfish may be signed in under. */
  handle: string;
}

/**
 * The settings for X, if all of them are there. The name is part of them so
 * that Bigfish can only ever be signed in as the account meant for it: a
 * sign-in finished in a browser that is signed in to X as someone else is
 * turned away.
 */
export const readXSettings = (
  clientId: string | undefined,
  clientSecret: string | undefined,
  handle: string | undefined
): XSettings | null => {
  const name = tidyHandle(handle ?? "");

  return clientId && clientSecret && name !== null
    ? { clientId, clientSecret, handle: name }
    : null;
};

/**
 * Why something written to Bigfish was not taken in, or was let go:
 *
 * - `unnamed`: X did not say who wrote it.
 * - `own`: Bigfish wrote it.
 * - `repost`: it passes on someone else's post.
 * - `aside`: it is part of a conversation with someone else, or calls
 *   someone else as well.
 * - `stop`: it asks Bigfish to stop, and its author is never answered again.
 * - `quiet`: its author asked that before.
 * - `empty`: there was nothing in it but names and addresses.
 * - `crowded`: its author has had their share for the day, or enough is
 *   waiting already.
 * - `unfit`, `food`, `gone`: what the checks and the judge made of it.
 * - `lost`: it could not be looked at.
 */
export type Dropped =
  | "unnamed"
  | "own"
  | "repost"
  | "aside"
  | "stop"
  | "quiet"
  | "empty"
  | "crowded"
  | "unfit"
  | "food"
  | "gone"
  | "lost";

/** What is made of a post that names Bigfish, before anything is asked of a model. */
export type Sifted =
  | { take: true; author: string; handle: string; text: string }
  | { take: false; why: Dropped; author: string | null };

/** A post that only passes on another. */
const REPOST = /^RT [@＠]/u;

/** A name being called, anywhere in a post. */
const CALLED = /[@＠][A-Za-z0-9_]{1,15}/gu;

/** A web address. X writes every link in a post as one of its own. */
const ADDRESS_IN_TEXT = /\b(?:https?:\/\/|www\.)\S+/giu;

/** The three marks X writes in a roundabout way. */
const ESCAPED: readonly (readonly [RegExp, string])[] = [
  [/&lt;/gu, "<"],
  [/&gt;/gu, ">"],
  [/&amp;/gu, "&"],
];

/**
 * Whether a post is not to Bigfish alone: an answer to someone else, or one
 * that calls anyone besides Bigfish. X sends an answer to everyone the post
 * it answers called, so answering such a post would be writing to people
 * who never wrote to Bigfish, and to anyone among them who asked Bigfish to
 * stop.
 */
const isAside = (post: Mentioned, me: XAccount): boolean =>
  (post.inReplyTo !== null && post.inReplyTo !== me.id) ||
  [...post.text.matchAll(CALLED)].some(
    ([called]) => !sameHandle(called.slice(1), me.handle)
  );

const NOT_WORDS = /[^\p{L}\p{N}']+/gu;
const CURLY = /[‘’]/gu;

/** A whole post that says this, and nothing else, asks Bigfish to stop. */
const STOPS: ReadonlySet<string> = new Set([
  "cancel",
  "end",
  "opt out",
  "optout",
  "quit",
  "stop",
  "stop all",
  "stopall",
  "unsubscribe",
]);

/** A post with any of these in it asks Bigfish to stop. */
const STOP_PHRASES = [
  "do not answer",
  "do not reply",
  "don't answer",
  "don't reply",
  "dont answer",
  "dont reply",
  "leave me alone",
  "opt out",
  "stop answering",
  "stop messaging",
  "stop posting",
  "stop replying",
  "stop talking to me",
  "stop tweeting",
  "unsubscribe",
];

/**
 * Whether what someone wrote asks not to be written to. X asks an account
 * that answers by itself to notice the usual ways of saying so, and to stop.
 */
export const asksToStop = (text: string): boolean => {
  const plain = text
    .toLowerCase()
    .replaceAll(CURLY, "'")
    .replaceAll(NOT_WORDS, " ")
    .trim();

  return (
    STOPS.has(plain) || STOP_PHRASES.some((phrase) => plain.includes(phrase))
  );
};

/** What someone wrote, without the names it calls or any address in it. */
const wordsOf = (text: string): string => {
  let plain = text.replaceAll(CALLED, " ").replaceAll(ADDRESS_IN_TEXT, " ");

  for (const [escaped, mark] of ESCAPED) {
    plain = plain.replaceAll(escaped, mark);
  }

  return tidyWords(plain);
};

/**
 * Decides whether a post that names Bigfish is something written to Bigfish,
 * and tidies it if it is. Only a post of someone's own that calls Bigfish and
 * nobody else, or such an answer to one of Bigfish's, is taken: never Bigfish's
 * own, a post passed on, a word in someone else's conversation, or a post
 * that calls others too.
 */
export const sift = (post: Mentioned, me: XAccount): Sifted => {
  const author = post.authorId;
  const handle = tidyHandle(post.handle ?? "");

  if (author === null || handle === null) {
    return { author, take: false, why: "unnamed" };
  }

  if (author === me.id) {
    return { author, take: false, why: "own" };
  }

  if (REPOST.test(post.text)) {
    return { author, take: false, why: "repost" };
  }

  if (isAside(post, me)) {
    return { author, take: false, why: "aside" };
  }

  const text = wordsOf(post.text);

  if (asksToStop(text)) {
    return { author, take: false, why: "stop" };
  }

  return text === ""
    ? { author, take: false, why: "empty" }
    : { author, handle, take: true, text: clip(text, MENTION_MAX_LENGTH) };
};

/** Something written to Bigfish, as Bigfish and viewers are told of it. */
export const newsOfMention = (
  mention: { handle: string; text: string },
  at: number
): WorldEvent => ({
  at,
  kind: "mention",
  // Tidied again by the rules of today, as a note is when it is told.
  text: `@${mention.handle} wrote to Bigfish on X: “${tidyWords(mention.text)}”`,
});

/** Something Bigfish wrote for X, and what became of it. */
// A type alias, not an interface, so it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Sent = {
  text: string;
  /** Who it answers, if it is an answer. */
  handle: string | null;
  /** What X calls it. Null if it did not go out, as far as is known. */
  post: string | null;
};

/** Where a post is, by what X calls it, whoever wrote it. */
export const postLink = (post: string): string =>
  `https://x.com/i/status/${post}`;

/** What Bigfish is told, and viewers are shown, when a post has been sent or not. */
export const newsOfPost = (sent: Sent, at: number): WorldEvent => {
  if (sent.post === null) {
    return {
      at,
      kind: "posted",
      text: "The phone could not send what Bigfish wrote for X.",
    };
  }

  return {
    at,
    kind: "posted",
    link: postLink(sent.post),
    text:
      sent.handle === null
        ? `Bigfish posted on X: “${sent.text}”`
        : `Bigfish answered @${sent.handle} on X: “${sent.text}”`,
  };
};

/** Whether tokens are about to run out, or have. */
export const needsRenewing = (tokens: Tokens, now: number): boolean =>
  tokens.expiresAt - now < RENEW_WITHIN_MS;

/**
 * The real time a look back begins at: so many hours before the sign-in.
 * Null if that is not a whole number of hours, from one to the most.
 */
export const lookBackFrom = (since: number, hours: number): number | null =>
  Number.isInteger(hours) && hours >= 1 && hours <= LOOK_BACK_MOST_HOURS
    ? since - hours * REAL_HOUR_MS
    : null;
