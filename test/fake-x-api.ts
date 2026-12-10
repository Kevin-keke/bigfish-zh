import type { JsonObject } from "../src/server/json.ts";
import { isText, readRecord } from "../src/server/json.ts";
import type { Ask } from "../src/server/x-api.ts";

/**
 * A pretend X, good enough to sign Bigfish in, hand over what has been written
 * to Bigfish and take what Bigfish posts, with nothing leaving the machine. It
 * keeps a note of everything it was asked.
 *
 * It only proves our own logic. It was written from X's docs, as the code it
 * stands in for X to was, so it cannot show that X itself behaves like this.
 */

/** One request the pretend X was sent. */
export interface Sent {
  method: string;
  /** The address asked, without what follows the question mark. */
  address: string;
  /** What followed the question mark. */
  query: Record<string, string>;
  /** What was shown to say who is asking. */
  shown: string | null;
  /** What was sent as a form, if a form was. */
  form: Record<string, string>;
  /** What was sent as JSON, if JSON was. */
  json: JsonObject | null;
}

/** An account on the pretend X. */
export interface Account {
  id: string;
  username: string;
}

/** A post on the pretend X that names the account Bigfish is signed in as. */
export interface Naming {
  id: string;
  from: Account;
  text: string;
  /** Whose post it answers, if it is an answer. */
  answers?: Account;
  /**
   * The real time it was written. One with none was written just now: after
   * any time X is asked to begin at, and too late for any it is asked to
   * end at.
   */
  at?: number;
}

/** What Bigfish posted to the pretend X. */
export interface Posted {
  id: string;
  text: string;
  /** The post it answers, if it is an answer. */
  answers: string | null;
}

export interface FakeXOptions {
  clientId: string;
  clientSecret: string;
  /** Whose browser is sent to X to say yes. */
  account?: Account;
  /** Whether X hands over a token to renew the sign-in with. */
  renewable?: boolean;
}

export interface FakeX {
  ask: Ask;
  /** Everything it was asked, in order. */
  sent: Sent[];
  /** What Bigfish posted, in order. */
  posted: Posted[];
  /** The account whose browser says yes, which a test may change. */
  account: Account;
  /**
   * Stands in for the person at X saying yes: takes the address they were
   * sent to, and answers with what X sends their browser back with.
   */
  allow: (address: string) => { code: string; state: string };
  /** Has someone write a post that names the account. */
  write: (post: Naming) => void;
  /** Answers the next request with this, whatever it asks. */
  answerNext: (status: number, body?: JsonObject | string) => void;
  /** While true, X cannot be reached at all. */
  down: boolean;
  /**
   * While true, posts are handed over with nothing but their ID and words,
   * as X hands them over when it is not asked for more.
   */
  bare: boolean;
  /** While true, every token handed out so far is no longer taken. */
  forgetful: boolean;
}

const API = "https://api.x.com/2";

/** The account the tests sign Bigfish in as, unless they say otherwise. */
export const PIKKU: Account = { id: "2001", username: "bigfish_world" };

/** The first post Bigfish makes is called this, and each one after it one more. */
const FIRST_POST = 9001;

const TWO_HOURS = 7200;

const PLUS = /\+/gu;
const SLASH = /\//gu;
const PADDING = /[=]+$/u;

/** The hash PKCE has X keep of a sign-in's secret. */
const hashOf = async (verifier: string): Promise<string> => {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  );

  return btoa(String.fromCodePoint(...bytes))
    .replaceAll(PLUS, "-")
    .replaceAll(SLASH, "_")
    .replace(PADDING, "");
};

const problem = (status: number, detail: string): Response =>
  Response.json({ detail, status, title: "Problem" }, { status });

/** Whether one ID is newer than another, as numbers too long to be numbers. */
const isNewer = (id: string, than: string): boolean =>
  BigInt(id) > BigInt(than);

/** A sign-in someone has said yes to, until its code is exchanged. */
interface Allowed {
  challenge: string;
  redirect: string;
}

export const createFakeX = (options: FakeXOptions): FakeX => {
  const { renewable = true } = options;
  const allowed = new Map<string, Allowed>();
  const naming: Naming[] = [];
  const queued: Response[] = [];
  let access: string | null = null;
  let refresh: string | null = null;
  let issued = 0;

  const issue = (): Response => {
    issued += 1;
    access = `access-${issued}`;
    refresh = renewable ? `refresh-${issued}` : null;

    const handed: JsonObject = {
      access_token: access,
      expires_in: TWO_HOURS,
      scope: "tweet.read tweet.write users.read offline.access",
      token_type: "bearer",
    };

    if (refresh !== null) {
      handed.refresh_token = refresh;
    }

    return Response.json(handed);
  };

  const exchange = async (form: Record<string, string>): Promise<Response> => {
    const sign = allowed.get(form.code ?? "");
    allowed.delete(form.code ?? "");

    if (
      sign === undefined ||
      sign.redirect !== form.redirect_uri ||
      sign.challenge !== (await hashOf(form.code_verifier ?? ""))
    ) {
      return Response.json(
        {
          error: "invalid_request",
          error_description: "That code is no good.",
        },
        { status: 400 }
      );
    }

    return issue();
  };

  const token = async (form: Record<string, string>): Promise<Response> => {
    if (form.grant_type === "authorization_code") {
      return await exchange(form);
    }

    if (refresh === null || form.refresh_token !== refresh) {
      return Response.json(
        {
          error: "invalid_request",
          error_description: "Value passed for the token was invalid.",
        },
        { status: 400 }
      );
    }

    return issue();
  };

  /** A post as X hands it over: bare, or with who wrote it and who it answers. */
  const handed = (post: Naming): JsonObject => {
    const data: JsonObject = {
      edit_history_tweet_ids: [post.id],
      id: post.id,
      text: post.text,
    };

    if (!fake.bare) {
      data.author_id = post.from.id;
    }

    if (!fake.bare && post.answers !== undefined) {
      data.in_reply_to_user_id = post.answers.id;
    }

    return data;
  };

  const handOver = (query: Record<string, string>): Response => {
    const most = Number(query.max_results);

    if (!(most >= 5 && most <= 100)) {
      return problem(400, "max_results must be between 5 and 100.");
    }

    const since = query.since_id;
    const begins = Date.parse(query.start_time ?? "");
    const ends = Date.parse(query.end_time ?? "");

    if (begins >= ends) {
      return problem(400, "start_time must be earlier than end_time.");
    }

    const found = naming
      .filter((post) => since === undefined || isNewer(post.id, since))
      .filter((post) => !((post.at ?? Infinity) < begins))
      .filter((post) => !((post.at ?? Infinity) >= ends))
      .toSorted((one, other) => (isNewer(one.id, other.id) ? -1 : 1))
      .slice(0, most);

    if (found.length === 0) {
      return Response.json({ meta: { result_count: 0 } });
    }

    const users = new Map<string, Account>();

    for (const post of found) {
      users.set(post.from.id, post.from);
    }

    const answer: JsonObject = {
      data: found.map(handed),
      meta: {
        newest_id: found[0]?.id ?? null,
        oldest_id: found.at(-1)?.id ?? null,
        result_count: found.length,
      },
    };

    if (!fake.bare) {
      answer.includes = {
        users: [...users.values()].map((user) => ({
          id: user.id,
          name: user.username,
          username: user.username,
        })),
      };
    }

    return Response.json(answer);
  };

  const post = (json: JsonObject | null): Response => {
    const text = json?.text;
    const answers = readRecord(json?.reply)?.in_reply_to_tweet_id;

    if (!isText(text) || text === "") {
      return problem(400, "A post needs words.");
    }

    const id = String(FIRST_POST + fake.posted.length);
    fake.posted.push({ answers: isText(answers) ? answers : null, id, text });

    return Response.json({ data: { id, text } }, { status: 201 });
  };

  const asApp = `Basic ${btoa(`${options.clientId}:${options.clientSecret}`)}`;

  const answer = async (sent: Sent): Promise<Response> => {
    const next = queued.shift();

    if (next !== undefined) {
      return next;
    }

    if (sent.address.startsWith(`${API}/oauth2/`)) {
      if (sent.shown !== asApp) {
        return Response.json({ error: "unauthorized_client" }, { status: 401 });
      }

      return sent.address.endsWith("/token")
        ? await token(sent.form)
        : Response.json({ revoked: true });
    }

    if (
      fake.forgetful ||
      access === null ||
      sent.shown !== `Bearer ${access}`
    ) {
      return problem(401, "Unauthorized");
    }

    if (sent.address === `${API}/users/me`) {
      return Response.json({
        data: { ...fake.account, name: fake.account.username },
      });
    }

    if (sent.address === `${API}/users/${fake.account.id}/mentions`) {
      return handOver(sent.query);
    }

    return sent.address === `${API}/tweets` && sent.method === "POST"
      ? post(sent.json)
      : problem(404, "There is nothing at that address.");
  };

  const fake: FakeX = {
    account: options.account ?? PIKKU,
    allow: (address) => {
      const asked = new URL(address).searchParams;
      const code = `code-${allowed.size + 1}-${issued}`;

      allowed.set(code, {
        challenge: asked.get("code_challenge") ?? "",
        redirect: asked.get("redirect_uri") ?? "",
      });

      return { code, state: asked.get("state") ?? "" };
    },
    answerNext: (status, body = {}) => {
      queued.push(
        isText(body)
          ? new Response(body, { status })
          : Response.json(body, { status })
      );
    },
    ask: async (address, init) => {
      const url = new URL(address);
      const headers = new Headers(init.headers);
      // Everything Bigfish sends X is sent as text.
      const body = String(init.body ?? "");
      const isForm = headers.get("Content-Type")?.includes("form") ?? false;

      const sent: Sent = {
        address: `${url.origin}${url.pathname}`,
        form: isForm ? Object.fromEntries(new URLSearchParams(body)) : {},
        json: isForm ? null : readRecord(body),
        method: init.method ?? "GET",
        query: Object.fromEntries(url.searchParams),
        shown: headers.get("Authorization"),
      };

      fake.sent.push(sent);

      if (fake.down) {
        throw new TypeError("The pretend X is down.");
      }

      return await answer(sent);
    },
    bare: false,
    down: false,
    forgetful: false,
    posted: [],
    sent: [],
    write: (written) => {
      naming.push(written);
    },
  };

  return fake;
};
