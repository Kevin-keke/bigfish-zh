import type { Json, JsonObject } from "./json.ts";
import { isList, isNumber, isObject, isText, readRecord } from "./json.ts";
import { clip } from "./text.ts";

/**
 * As much of X's API as Bigfish uses: signing in, saying who is signed in,
 * reading what has been written to Bigfish there, and posting.
 *
 * Signing in is OAuth 2.0 with PKCE, the one way X leaves open to a new app.
 * A person signed in to X in a browser is sent to X to say that this app may
 * post for them, and X sends them back with a code, which is exchanged for
 * a token that lasts two hours and another that renews it.
 *
 * Only what X names the same in every version of its docs is asked for, and
 * what it answers is read as JSON and taken a field at a time, since X has
 * been renaming things. These shapes were read from X's docs and its
 * description of the API. No test here calls X, so the first sign-in of a
 * running Bigfish is the first time they meet the service itself.
 */

/** Where a person is sent to say that the app may act for them. */
export const AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";

const API = "https://api.x.com/2";
const TOKEN_URL = `${API}/oauth2/token`;
const REVOKE_URL = `${API}/oauth2/revoke`;

/**
 * What the app asks to be allowed: to read posts and who wrote them, to
 * write posts, and to stay signed in without the person being there.
 */
export const SCOPES = [
  "tweet.read",
  "tweet.write",
  "users.read",
  "offline.access",
];

/** Asks another service for something. It is `fetch`, or stands in for it. */
export type Ask = (url: string, init: RequestInit) => Promise<Response>;

/** The app's own name and secret at X, and the way it asks X for things. */
export interface XApp {
  clientId: string;
  clientSecret: string;
  ask: Ask;
}

/** What X hands over to be shown with each request, and to renew it with. */
export interface Tokens {
  access: string;
  /** Null if X gave none, and then the sign-in lasts only as long as `access`. */
  refresh: string | null;
  /** The real time `access` stops working. */
  expiresAt: number;
}

/** X turned a request down, or could not be reached. */
export class XError extends Error {
  /** The status X answered with, or 0 if it never answered. */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "XError";
    this.status = status;
  }
}

/** How long any one request to X is given. */
export const X_LIMIT_MS = 15_000;

/** How much of what X said went wrong is kept. */
const WHY_MAX = 200;

const SECOND_MS = 1000;

/** X's tokens last two hours, which is what is assumed if it does not say. */
const TWO_HOURS_SECONDS = 7200;

const PLUS = /\+/gu;
const SLASH = /\//gu;
const PADDING = /[=]+$/u;

/** Bytes as text that is safe in an address, as PKCE asks for. */
const urlSafe = (bytes: Uint8Array): string =>
  btoa(String.fromCodePoint(...bytes))
    .replaceAll(PLUS, "-")
    .replaceAll(SLASH, "_")
    .replace(PADDING, "");

const TICKET_BYTES = 32;

/** A long random word, for a sign-in's ticket and its secret. */
export const randomWord = (): string =>
  urlSafe(crypto.getRandomValues(new Uint8Array(TICKET_BYTES)));

/** What X is shown of a sign-in's secret: its hash, never the secret. */
export const challengeFor = async (verifier: string): Promise<string> =>
  urlSafe(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
    )
  );

/** A sign-in as it is begun. */
export interface SignIn {
  clientId: string;
  /** Where X sends the person back to, which must be one the app has named. */
  redirect: string;
  /** The ticket that comes back with them, to show the sign-in is this one. */
  state: string;
  challenge: string;
}

/** The address a person is sent to, to say the app may act for them. */
export const authorizeUrl = (signIn: SignIn): string => {
  const url = new URL(AUTHORIZE_URL);

  url.search = new URLSearchParams({
    client_id: signIn.clientId,
    code_challenge: signIn.challenge,
    code_challenge_method: "S256",
    redirect_uri: signIn.redirect,
    response_type: "code",
    scope: SCOPES.join(" "),
    state: signIn.state,
  })
    .toString()
    // A space is written as a plus sign there, and X's own examples write
    // the one between scopes the other way.
    .replaceAll(PLUS, "%20");

  return url.toString();
};

/** The first of the fields named that holds text, if any does. */
const firstText = (fields: JsonObject, names: readonly string[]): string => {
  for (const name of names) {
    const value = fields[name];

    if (isText(value) && value !== "") {
      return value;
    }
  }

  return "";
};

/** What X said went wrong, in a line. It says so in several ways. */
const WHY_FIELDS = ["detail", "error_description", "message", "title", "error"];

const whyOf = (status: number, body: string): string => {
  const said = firstText(readRecord(body) ?? {}, WHY_FIELDS);

  return said === ""
    ? `X answered ${status}.`
    : `X answered ${status}: ${clip(said, WHY_MAX)}`;
};

/** Asks X for something and reads its answer as JSON, or throws an `XError`. */
const askX = async (
  ask: Ask,
  url: string,
  init: RequestInit
): Promise<JsonObject> => {
  let response: Response;
  let body: string;

  try {
    response = await ask(url, {
      ...init,
      signal: AbortSignal.timeout(X_LIMIT_MS),
    });
    body = await response.text();
  } catch (error) {
    const why = error instanceof Error ? error.name : "Error";

    throw new XError(`X could not be reached (${why}).`, 0);
  }

  if (!response.ok) {
    throw new XError(whyOf(response.status, body), response.status);
  }

  return readRecord(body) ?? {};
};

/** The app's name and secret, as X asks a confidential client to show them. */
const basic = ({ clientId, clientSecret }: XApp): string =>
  `Basic ${btoa(`${clientId}:${clientSecret}`)}`;

/** Asks X's token address for something, as a form, as the app. */
const askAsApp = async (
  app: XApp,
  url: string,
  form: Record<string, string>
): Promise<JsonObject> =>
  await askX(app.ask, url, {
    body: new URLSearchParams(form).toString(),
    headers: {
      Authorization: basic(app),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    method: "POST",
  });

/** Reads the tokens out of X's answer, or throws if there is none to use. */
const tokensFrom = (
  answer: JsonObject,
  now: number,
  before: string | null
): Tokens => {
  const access = answer.access_token;
  const lasts = answer.expires_in;

  if (!isText(access) || access === "") {
    throw new XError("X answered without a token.", 0);
  }

  const renewed = firstText(answer, ["refresh_token"]);

  return {
    access,
    expiresAt:
      now +
      (isNumber(lasts) && lasts > 0 ? lasts : TWO_HOURS_SECONDS) * SECOND_MS,
    // X may hand over a new one each time. If it does not, the old one holds.
    refresh: renewed === "" ? before : renewed,
  };
};

/** What X sent the person back with, and what the sign-in was begun with. */
export interface Returned {
  code: string;
  verifier: string;
  redirect: string;
}

/** Exchanges the code a person came back with for tokens. */
export const exchangeCode = async (
  app: XApp,
  returned: Returned,
  now: number
): Promise<Tokens> =>
  tokensFrom(
    await askAsApp(app, TOKEN_URL, {
      code: returned.code,
      code_verifier: returned.verifier,
      grant_type: "authorization_code",
      redirect_uri: returned.redirect,
    }),
    now,
    null
  );

/** Renews tokens that are running out. */
export const refreshTokens = async (
  app: XApp,
  refresh: string,
  now: number
): Promise<Tokens> =>
  tokensFrom(
    await askAsApp(app, TOKEN_URL, {
      grant_type: "refresh_token",
      refresh_token: refresh,
    }),
    now,
    refresh
  );

/** Tells X that a token is done with. */
export const revokeToken = async (app: XApp, token: string): Promise<void> => {
  await askAsApp(app, REVOKE_URL, { token });
};

const bearer = (access: string) => ({ Authorization: `Bearer ${access}` });

/** An ID as X writes one: a whole number, as text. */
const X_ID = /^\d{1,19}$/u;

const idOf = (value: Json | undefined): string | null =>
  isText(value) && X_ID.test(value) ? value : null;

/** An account on X: its ID, and the name it is written to by. */
export interface XAccount {
  id: string;
  handle: string;
}

/** Who the tokens belong to. */
export const whoAmI = async (ask: Ask, access: string): Promise<XAccount> => {
  const answer = await askX(ask, `${API}/users/me`, {
    headers: bearer(access),
    method: "GET",
  });

  const data = readRecord(answer.data) ?? {};
  const id = idOf(data.id);
  const handle = data.username;

  if (id === null || !isText(handle) || handle === "") {
    throw new XError("X did not say who is signed in.", 0);
  }

  return { handle, id };
};

/** A post that names Bigfish, as X hands it over. */
export interface Mentioned {
  id: string;
  text: string;
  /** Who wrote it, if X said. */
  authorId: string | null;
  /** The name they write under, if X said. */
  handle: string | null;
  /** Whose post it answers, if it is an answer and X said. */
  inReplyTo: string | null;
}

/** What is asked for when reading what has been written to Bigfish. */
export interface MentionsAsked {
  /** Bigfish's own ID on X. */
  userId: string;
  /** The newest post already read. Only newer ones are wanted. */
  sinceId: string | null;
  /** With nothing read yet, only what was written after this real time. */
  startAt: number;
  /** And only what was written before this one, if one is given. */
  endAt?: number;
  /** The most to hand over. X takes no fewer than five. */
  most: number;
}

/** The newest posts that name Bigfish, and the newest ID among them. */
export interface Mentions {
  posts: Mentioned[];
  newestId: string | null;
}

/** The names of the accounts X sent along with the posts, by their IDs. */
const handlesIn = (includes: Json | undefined): Map<string, string> => {
  const users = readRecord(includes)?.users;
  const handles = new Map<string, string>();

  for (const user of isList(users) ? users : []) {
    const id = isObject(user) ? idOf(user.id) : null;

    if (isObject(user) && id !== null && isText(user.username)) {
      handles.set(id, user.username);
    }
  }

  return handles;
};

/** Whether one ID is newer than another: they count up, and are not all one length. */
const isNewer = (id: string, than: string | null): boolean =>
  than === null ||
  id.length > than.length ||
  (id.length === than.length && id > than);

const MILLISECONDS = /\.\d{3}Z$/u;

/** A real time as X takes one: to the second, in Greenwich's time. */
const stamp = (real: number): string =>
  new Date(real).toISOString().replace(MILLISECONDS, "Z");

/**
 * Reads what has been written to an account since the last look, newest
 * first. It asks once and never for the next page: when more has been
 * written than is asked for, the older of it is never read, so that a flood
 * costs no more than a trickle.
 */
export const readMentions = async (
  ask: Ask,
  access: string,
  asked: MentionsAsked
): Promise<Mentions> => {
  const url = new URL(`${API}/users/${asked.userId}/mentions`);

  // Each of these adds its field to a post, and X sends the account along.
  url.searchParams.set("expansions", "author_id,in_reply_to_user_id");
  url.searchParams.set("max_results", String(asked.most));

  if (asked.sinceId === null) {
    url.searchParams.set("start_time", stamp(asked.startAt));
  } else {
    url.searchParams.set("since_id", asked.sinceId);
  }

  if (asked.endAt !== undefined) {
    url.searchParams.set("end_time", stamp(asked.endAt));
  }

  const answer = await askX(ask, url.toString(), {
    headers: bearer(access),
    method: "GET",
  });

  const handles = handlesIn(answer.includes);
  const posts: Mentioned[] = [];
  let newestId = idOf(readRecord(answer.meta)?.newest_id);

  for (const post of isList(answer.data) ? answer.data : []) {
    const id = isObject(post) ? idOf(post.id) : null;

    if (isObject(post) && id !== null && isText(post.text)) {
      const authorId = idOf(post.author_id);

      posts.push({
        authorId,
        handle:
          handles.get(authorId ?? "") ??
          (isText(post.username) ? post.username : null),
        id,
        inReplyTo: idOf(post.in_reply_to_user_id),
        text: post.text,
      });

      newestId = isNewer(id, newestId) ? id : newestId;
    }
  }

  return { newestId, posts };
};

/** Something to post: the words, and the post it answers if it is an answer. */
export interface Posting {
  text: string;
  replyTo: string | null;
}

/**
 * Posts. It is asked once and never again: a post whose answer never came
 * may have gone out all the same, and one sent twice would be two posts.
 */
export const sendPost = async (
  ask: Ask,
  access: string,
  posting: Posting
): Promise<string> => {
  const answer = await askX(ask, `${API}/tweets`, {
    body: JSON.stringify(
      posting.replyTo === null
        ? { text: posting.text }
        : {
            reply: { in_reply_to_tweet_id: posting.replyTo },
            text: posting.text,
          }
    ),
    headers: { ...bearer(access), "Content-Type": "application/json" },
    method: "POST",
  });

  const id = idOf(readRecord(answer.data)?.id);

  if (id === null) {
    throw new XError("X took the post and did not say what it is called.", 0);
  }

  return id;
};
