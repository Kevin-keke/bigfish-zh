import { describe, expect, it } from "bun:test";

import {
  AUTHORIZE_URL,
  SCOPES,
  XError,
  authorizeUrl,
  challengeFor,
  exchangeCode,
  randomWord,
  readMentions,
  refreshTokens,
  revokeToken,
  sendPost,
  whoAmI,
} from "../../src/server/x-api.ts";
import type { Tokens, XApp } from "../../src/server/x-api.ts";
import type { FakeX } from "../fake-x-api.ts";
import { PIKKU, createFakeX } from "../fake-x-api.ts";

const CLIENT = { clientId: "pikkus-app", clientSecret: "not-a-real-secret" };
const REDIRECT = "https://pikku.test/api/x/callback";

/** What the app shows X to say who it is: its name and secret, as one word. */
const AS_APP = `Basic ${btoa("pikkus-app:not-a-real-secret")}`;

const NOW = Date.UTC(2026, 11, 7, 12);
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

const SAM = { id: "301", username: "sam" };
const MO = { id: "302", username: "Mo_2" };

const appFor = (x: FakeX): XApp => ({ ...CLIENT, ask: x.ask });

/** Signs in to a pretend X as a person saying yes would, and gives the tokens. */
const signIn = async (x: FakeX): Promise<Tokens> => {
  const verifier = randomWord();

  const { code } = x.allow(
    authorizeUrl({
      challenge: await challengeFor(verifier),
      clientId: CLIENT.clientId,
      redirect: REDIRECT,
      state: randomWord(),
    })
  );

  return await exchangeCode(
    appFor(x),
    { code, redirect: REDIRECT, verifier },
    NOW
  );
};

/** How asking X for something failed. Anything that does not fail so fails the test. */
const refusalOf = async <Done>(work: Promise<Done>): Promise<XError> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof XError) {
      return error;
    }

    throw error;
  }

  throw new Error("X was asked, and did not turn it down.");
};

describe("a sign-in to X, as it is begun", () => {
  it("has a ticket and a secret that are long, random and safe in an address", () => {
    const words = [randomWord(), randomWord()];

    expect(words[0]).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(words[1]).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(words[0]).not.toBe(words[1]);
  });

  it("shows X the hash of its secret, as PKCE has it", async () => {
    // The worked example in the standard, RFC 7636.
    await expect(
      challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
    ).resolves.toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("sends the person to X with what the app is, wants and will check", () => {
    const address = authorizeUrl({
      challenge: "the-hash",
      clientId: CLIENT.clientId,
      redirect: REDIRECT,
      state: "the-ticket",
    });

    const url = new URL(address);

    expect(`${url.origin}${url.pathname}`).toBe(AUTHORIZE_URL);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: "pikkus-app",
      code_challenge: "the-hash",
      code_challenge_method: "S256",
      redirect_uri: REDIRECT,
      response_type: "code",
      scope: SCOPES.join(" "),
      state: "the-ticket",
    });
    // The scopes are parted as X's own examples part them.
    expect(address).toContain(
      "scope=tweet.read%20tweet.write%20users.read%20offline.access"
    );
    expect(address).not.toContain("+");
  });
});

describe("the tokens X hands over", () => {
  it("are had for the code a person comes back with, by the app showing who it is", async () => {
    const x = createFakeX(CLIENT);
    const tokens = await signIn(x);
    const [sent] = x.sent;

    expect(tokens).toStrictEqual({
      access: "access-1",
      expiresAt: NOW + TWO_HOURS_MS,
      refresh: "refresh-1",
    });
    expect(sent).toMatchObject({
      address: "https://api.x.com/2/oauth2/token",
      method: "POST",
      shown: AS_APP,
    });
    expect(Object.keys(sent?.form ?? {}).toSorted()).toStrictEqual([
      "code",
      "code_verifier",
      "grant_type",
      "redirect_uri",
    ]);
    expect(sent?.form).toMatchObject({
      grant_type: "authorization_code",
      redirect_uri: REDIRECT,
    });
  });

  it("are not had for a code with the wrong secret, and X's reason is kept", async () => {
    const x = createFakeX(CLIENT);

    const { code } = x.allow(
      authorizeUrl({
        challenge: await challengeFor("the secret"),
        clientId: CLIENT.clientId,
        redirect: REDIRECT,
        state: "the-ticket",
      })
    );

    const refusal = await refusalOf(
      exchangeCode(
        appFor(x),
        { code, redirect: REDIRECT, verifier: "another secret" },
        NOW
      )
    );

    expect(refusal.name).toBe("XError");
    expect(refusal.status).toBe(400);
    expect(refusal.message).toBe("X answered 400: That code is no good.");
  });

  it("are renewed with the token for renewing, which X may change each time", async () => {
    const x = createFakeX(CLIENT);
    const first = await signIn(x);
    const later = NOW + TWO_HOURS_MS;
    const second = await refreshTokens(appFor(x), first.refresh ?? "", later);

    expect(second).toStrictEqual({
      access: "access-2",
      expiresAt: later + TWO_HOURS_MS,
      refresh: "refresh-2",
    });
    expect(x.sent.at(-1)).toMatchObject({
      address: "https://api.x.com/2/oauth2/token",
      form: { grant_type: "refresh_token", refresh_token: "refresh-1" },
      shown: AS_APP,
    });
  });

  it("keep the old token for renewing if X hands over no new one, and last two hours if X does not say", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(200, { access_token: "access-9" });

    await expect(
      refreshTokens(appFor(x), "refresh-1", NOW)
    ).resolves.toStrictEqual({
      access: "access-9",
      expiresAt: NOW + TWO_HOURS_MS,
      refresh: "refresh-1",
    });
  });

  it("last as long as X says they do", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(200, { access_token: "access-9", expires_in: 60 });
    const tokens = await refreshTokens(appFor(x), "refresh-1", NOW);

    expect(tokens.expiresAt).toBe(NOW + 60_000);
  });

  it("are not made up when X answers without one", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(200, { token_type: "bearer" });
    const refusal = await refusalOf(refreshTokens(appFor(x), "refresh-1", NOW));

    expect(refusal.message).toBe("X answered without a token.");
    expect(refusal.status).toBe(0);
  });

  it("are not renewed with a token X does not know", async () => {
    const x = createFakeX(CLIENT);
    await signIn(x);
    const refusal = await refusalOf(refreshTokens(appFor(x), "stale", NOW));

    expect(refusal.status).toBe(400);
    expect(refusal.message).toBe(
      "X answered 400: Value passed for the token was invalid."
    );
  });

  it("are handed back to X when they are done with", async () => {
    const x = createFakeX(CLIENT);
    await revokeToken(appFor(x), "refresh-1");

    expect(x.sent).toMatchObject([
      {
        address: "https://api.x.com/2/oauth2/revoke",
        form: { token: "refresh-1" },
        method: "POST",
        shown: AS_APP,
      },
    ]);
  });
});

describe("asking X who is signed in", () => {
  it("gives the account the tokens belong to", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);

    await expect(whoAmI(x.ask, access)).resolves.toStrictEqual({
      handle: "bigfish_world",
      id: "2001",
    });
    expect(x.sent.at(-1)).toMatchObject({
      address: "https://api.x.com/2/users/me",
      method: "GET",
      shown: "Bearer access-1",
    });
  });

  it("fails if X does not say", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(200, {
      data: { id: "not a number", username: "bigfish_world" },
    });
    x.answerNext(200, { data: { id: "2001" } });
    x.answerNext(200, "not JSON at all");
    const oddId = await refusalOf(whoAmI(x.ask, "access-1"));
    const unnamed = await refusalOf(whoAmI(x.ask, "access-1"));
    const unread = await refusalOf(whoAmI(x.ask, "access-1"));

    expect([oddId.message, unnamed.message, unread.message]).toStrictEqual([
      "X did not say who is signed in.",
      "X did not say who is signed in.",
      "X did not say who is signed in.",
    ]);
  });
});

describe("asking X for anything", () => {
  it("fails with X's status and its reason when X turns it down", async () => {
    const x = createFakeX(CLIENT);
    const refusal = await refusalOf(whoAmI(x.ask, "a token X never gave"));

    expect(refusal.status).toBe(401);
    expect(refusal.message).toBe("X answered 401: Unauthorized");
  });

  it("fails with the status alone when X gives no reason that can be read", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(503, "<html>Over capacity</html>");
    x.answerNext(402, { title: "CreditsDepleted", type: "about:blank" });
    const down = await refusalOf(whoAmI(x.ask, "access-1"));
    const broke = await refusalOf(whoAmI(x.ask, "access-1"));

    expect(down.message).toBe("X answered 503.");
    expect(down.status).toBe(503);
    expect(broke.message).toBe("X answered 402: CreditsDepleted");
  });

  it("keeps only a line of a long reason", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(400, { detail: "no ".repeat(200) });
    const refusal = await refusalOf(whoAmI(x.ask, "access-1"));

    expect(refusal.message.length).toBeLessThan(230);
    expect(refusal.message.endsWith("…")).toBeTruthy();
  });

  it("fails without a status when X cannot be reached", async () => {
    const x = createFakeX(CLIENT);
    x.down = true;
    const refusal = await refusalOf(whoAmI(x.ask, "access-1"));

    expect(refusal.status).toBe(0);
    expect(refusal.message).toBe("X could not be reached (TypeError).");
  });

  it("fails as plainly when what goes wrong is not an error at all", async () => {
    const refusal = await refusalOf(
      // oxlint-disable-next-line prefer-promise-reject-errors -- the point of the test.
      whoAmI(() => Promise.reject("nothing"), "access-1")
    );

    expect(refusal.message).toBe("X could not be reached (Error).");
  });
});

describe("reading what has been written to Bigfish on X", () => {
  const asked = { most: 10, sinceId: null, startAt: NOW, userId: PIKKU.id };

  it("asks for what was written since Bigfish signed in, with who wrote each", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);
    x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
    x.write({
      answers: PIKKU,
      from: MO,
      id: "5002",
      text: "@bigfish_world yes",
    });
    const mentions = await readMentions(x.ask, access, asked);

    expect(mentions).toStrictEqual({
      newestId: "5002",
      posts: [
        {
          authorId: "302",
          handle: "Mo_2",
          id: "5002",
          inReplyTo: "2001",
          text: "@bigfish_world yes",
        },
        {
          authorId: "301",
          handle: "sam",
          id: "5001",
          inReplyTo: null,
          text: "@bigfish_world hello!",
        },
      ],
    });
    expect(x.sent.at(-1)).toStrictEqual({
      address: "https://api.x.com/2/users/2001/mentions",
      form: {},
      json: null,
      method: "GET",
      query: {
        expansions: "author_id,in_reply_to_user_id",
        max_results: "10",
        start_time: "2026-12-07T12:00:00Z",
      },
      shown: "Bearer access-1",
    });
  });

  it("asks only for what is newer than the newest it has read", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);
    x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
    x.write({ from: SAM, id: "5002", text: "@bigfish_world are you there?" });

    const mentions = await readMentions(x.ask, access, {
      ...asked,
      sinceId: "5001",
    });

    expect(mentions.posts.map((post) => post.id)).toStrictEqual(["5002"]);
    expect(x.sent.at(-1)?.query).toStrictEqual({
      expansions: "author_id,in_reply_to_user_id",
      max_results: "10",
      since_id: "5001",
    });
  });

  it("asks for what was written between two times, when given one to end at", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);
    const hour = 3_600_000;
    const early = { at: NOW - 4 * hour, from: SAM, id: "4001" };
    const before = { at: NOW - 2 * hour, from: SAM, id: "4002" };
    x.write({ ...early, text: "@bigfish_world is anyone there?" });
    x.write({ ...before, text: "@bigfish_world hello!" });
    x.write({ from: MO, id: "5001", text: "@bigfish_world just now" });
    const back = { ...asked, endAt: NOW, startAt: NOW - 3 * hour };
    const mentions = await readMentions(x.ask, access, back);

    expect(mentions.posts.map((post) => post.id)).toStrictEqual(["4002"]);
    expect(x.sent.at(-1)?.query).toStrictEqual({
      end_time: "2026-12-07T12:00:00Z",
      expansions: "author_id,in_reply_to_user_id",
      max_results: "10",
      start_time: "2026-12-07T09:00:00Z",
    });
    await expect(
      readMentions(x.ask, access, { ...back, startAt: NOW })
    ).rejects.toThrow("start_time must be earlier than end_time.");
  });

  it("finds nothing when nothing has been written", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);

    await expect(readMentions(x.ask, access, asked)).resolves.toStrictEqual({
      newestId: null,
      posts: [],
    });
  });

  it("takes a post without its author when X does not say who wrote it", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);
    x.bare = true;
    x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
    const mentions = await readMentions(x.ask, access, asked);

    expect(mentions.posts).toStrictEqual([
      {
        authorId: null,
        handle: null,
        id: "5001",
        inReplyTo: null,
        text: "@bigfish_world hello!",
      },
    ]);
  });

  it("takes the name from the post itself where X puts it there", async () => {
    const x = createFakeX(CLIENT);

    x.answerNext(200, {
      data: [{ author_id: "301", id: "5001", text: "hello", username: "sam" }],
      includes: { users: [{ id: "999", username: "someone_else" }, "odd"] },
    });

    const mentions = await readMentions(x.ask, "access-1", asked);

    expect(mentions.posts[0]?.handle).toBe("sam");
    expect(mentions.newestId).toBe("5001");
  });

  it("passes over anything that is not a post, and works out which is newest by itself", async () => {
    const x = createFakeX(CLIENT);

    x.answerNext(200, {
      data: [
        { id: "998", text: "an old one" },
        { id: "1000", text: "the newest, and a digit longer" },
        { id: "999", text: "one between" },
        { id: "1001" },
        { id: "words", text: "no ID that X would give" },
        "not a post",
      ],
      meta: { newest_id: "not an ID" },
    });

    const mentions = await readMentions(x.ask, "access-1", asked);

    expect(mentions.posts.map((post) => post.id)).toStrictEqual([
      "998",
      "1000",
      "999",
    ]);
    expect(mentions.newestId).toBe("1000");
  });

  it("never asks for a second page, however much was written", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);

    for (let id = 5001; id <= 5020; id += 1) {
      x.write({ from: SAM, id: String(id), text: "@bigfish_world hello!" });
    }

    const before = x.sent.length;
    const mentions = await readMentions(x.ask, access, asked);

    expect(mentions.posts).toHaveLength(10);
    expect(mentions.newestId).toBe("5020");
    expect(x.sent).toHaveLength(before + 1);
  });
});

describe("posting to X", () => {
  it("sends the words, and gives what X calls the post", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);

    const id = await sendPost(x.ask, access, {
      replyTo: null,
      text: "The tide is out.",
    });

    expect(id).toBe("9001");
    expect(x.posted).toStrictEqual([
      { answers: null, id: "9001", text: "The tide is out." },
    ]);
    expect(x.sent.at(-1)).toStrictEqual({
      address: "https://api.x.com/2/tweets",
      form: {},
      json: { text: "The tide is out." },
      method: "POST",
      query: {},
      shown: "Bearer access-1",
    });
  });

  it("sends an answer as an answer to the post it answers", async () => {
    const x = createFakeX(CLIENT);
    const { access } = await signIn(x);
    await sendPost(x.ask, access, { replyTo: "5001", text: "Hello, Sam." });

    expect(x.posted).toStrictEqual([
      { answers: "5001", id: "9001", text: "Hello, Sam." },
    ]);
    expect(x.sent.at(-1)?.json).toStrictEqual({
      reply: { in_reply_to_tweet_id: "5001" },
      text: "Hello, Sam.",
    });
  });

  it("fails if X does not say what the post is called", async () => {
    const x = createFakeX(CLIENT);
    x.answerNext(201, { data: { text: "The tide is out." } });

    const refusal = await refusalOf(
      sendPost(x.ask, "access-1", { replyTo: null, text: "The tide is out." })
    );

    expect(refusal.message).toBe(
      "X took the post and did not say what it is called."
    );
  });
});
