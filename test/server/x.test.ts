import { describe, expect, it } from "bun:test";

import type { Mentioned } from "../../src/server/x-api.ts";
import {
  MENTIONS_ASKED,
  MENTIONS_EVERY_MS,
  MENTIONS_KEPT_DAYS,
  MENTIONS_PER_AUTHOR,
  MENTIONS_READ_PER_DAY,
  MENTIONS_WAITING,
  MENTION_ATTEMPTS,
  MENTION_MAX_LENGTH,
  MENTION_RETRY_MS,
  MENTION_WAITS_MS,
  NO_X,
  RENEW_WITHIN_MS,
  SIGN_IN_MS,
  asksToStop,
  lookBackFrom,
  needsRenewing,
  newsOfMention,
  newsOfPost,
  postLink,
  readXSettings,
  sift,
} from "../../src/server/x.ts";

const MINUTE_MS = 60_000;
const ME = { handle: "bigfish_world", id: "2001" };

/** A post that names Bigfish, from someone called Sam, unless it says otherwise. */
const post = (text: string, changes: Partial<Mentioned> = {}): Mentioned => ({
  authorId: "301",
  handle: "sam",
  id: "5001",
  inReplyTo: null,
  text,
  ...changes,
});

describe("the settings for X", () => {
  it("are there when the app's name, its secret and Bigfish's name all are", () => {
    expect(readXSettings("app", "secret", "@Bigfish_World")).toStrictEqual({
      clientId: "app",
      clientSecret: "secret",
      handle: "Bigfish_World",
    });
  });

  it("are not there if any one is missing, or the name could not be one", () => {
    expect(readXSettings(undefined, "secret", "bigfish_world")).toBeNull();
    expect(readXSettings("app", "", "bigfish_world")).toBeNull();
    expect(readXSettings("app", "secret", undefined)).toBeNull();
    expect(readXSettings("app", "secret", "pikku world")).toBeNull();
  });

  it("begin with Bigfish signed out, and nothing read", () => {
    expect(NO_X).toStrictEqual({
      account: null,
      askedAt: 0,
      backTo: null,
      signingIn: null,
      sinceId: null,
      tokens: null,
      trouble: null,
    });
  });
});

describe("the limits on what X is asked", () => {
  it("are a few posts a quarter of an hour, and so many a day", () => {
    expect(MENTIONS_EVERY_MS).toBe(15 * MINUTE_MS);
    expect(MENTIONS_ASKED).toBe(10);
    expect(MENTIONS_READ_PER_DAY).toBe(200);
    expect(MENTIONS_PER_AUTHOR).toBe(2);
    expect(MENTIONS_WAITING).toBe(10);
  });

  it("let a thing wait a day for an answer, and be looked at twice", () => {
    expect(MENTION_WAITS_MS).toBe(24 * 60 * MINUTE_MS);
    expect(MENTION_ATTEMPTS).toBe(2);
    expect(MENTION_RETRY_MS).toBe(10 * MINUTE_MS);
    expect(MENTIONS_KEPT_DAYS).toBe(30);
    expect(SIGN_IN_MS).toBe(10 * MINUTE_MS);
  });
});

describe("a post that names Bigfish", () => {
  it("is taken if it is someone's own, without the names it calls", () => {
    expect(
      sift(post("@bigfish_world  hello from\nthe mainland!"), ME)
    ).toStrictEqual({
      author: "301",
      handle: "sam",
      take: true,
      text: "hello from the mainland!",
    });
    expect(
      sift(post("Good morning to @Bigfish_World from here"), ME)
    ).toMatchObject({ take: true, text: "Good morning to from here" });
  });

  it("is taken if it answers Bigfish and calls nobody else", () => {
    const answer = post("@bigfish_world I think so too", { inReplyTo: "2001" });

    expect(sift(answer, ME)).toMatchObject({
      take: true,
      text: "I think so too",
    });
  });

  it("is let go if it calls anyone else, since an answer would go to them too", () => {
    const answer = post("@mo @bigfish_world I think so too", {
      inReplyTo: "2001",
    });

    const along = post("@bigfish_world say hello to ＠mo");

    expect(sift(answer, ME)).toStrictEqual({
      author: "301",
      take: false,
      why: "aside",
    });
    expect(sift(along, ME)).toMatchObject({ take: false, why: "aside" });
    expect(
      sift(post("Good morning to @Bigfish_World and @mo"), ME)
    ).toMatchObject({ take: false, why: "aside" });
  });

  it("loses any address in it, and has its marks as they were written", () => {
    const linked = post(
      "@bigfish_world fish &amp; chips &lt;3 &gt; https://t.co/abc123 www.example.com"
    );

    expect(sift(linked, ME)).toMatchObject({
      take: true,
      text: "fish & chips <3 >",
    });
  });

  it("is cut to length", () => {
    const long = sift(post(`@bigfish_world ${"tide ".repeat(200)}`), ME);

    const text = long.take ? long.text : "";

    expect(text.endsWith("tide tide…")).toBeTruthy();
    expect(text.length).toBeLessThanOrEqual(MENTION_MAX_LENGTH);
    expect(text.length).toBeGreaterThan(MENTION_MAX_LENGTH - 10);
  });

  it("is let go if X does not say who wrote it, or under what name", () => {
    const text = "@bigfish_world hello";

    expect(sift(post(text, { authorId: null }), ME)).toStrictEqual({
      author: null,
      take: false,
      why: "unnamed",
    });
    expect(sift(post(text, { handle: null }), ME)).toStrictEqual({
      author: "301",
      take: false,
      why: "unnamed",
    });
    expect(sift(post(text, { handle: "not a name" }), ME)).toMatchObject({
      why: "unnamed",
    });
  });

  it("is let go if Bigfish wrote it, or it only passes another post on", () => {
    const own = post("Talking to myself, @bigfish_world", { authorId: "2001" });

    expect(sift(own, ME)).toStrictEqual({
      author: "2001",
      take: false,
      why: "own",
    });
    expect(sift(post("RT @bigfish_world: The tide is out."), ME)).toStrictEqual(
      {
        author: "301",
        take: false,
        why: "repost",
      }
    );
  });

  it("is let go if it is a word in someone else's conversation", () => {
    const toMo = post("@mo @bigfish_world what do you make of it?", {
      inReplyTo: "302",
    });

    const callingMo = post("@mo have you seen @bigfish_world today?");

    expect(sift(toMo, ME)).toStrictEqual({
      author: "301",
      take: false,
      why: "aside",
    });
    expect(sift(callingMo, ME)).toMatchObject({ take: false, why: "aside" });
  });

  it("is let go, and marks its author, if it asks Bigfish to stop", () => {
    expect(sift(post("@bigfish_world STOP."), ME)).toStrictEqual({
      author: "301",
      take: false,
      why: "stop",
    });
    expect(
      sift(post("@bigfish_world please don’t reply to me again"), ME)
    ).toMatchObject({ take: false, why: "stop" });
  });

  it("is let go if there is nothing in it but names and addresses", () => {
    expect(sift(post("@bigfish_world https://t.co/abc123"), ME)).toStrictEqual({
      author: "301",
      take: false,
      why: "empty",
    });
  });
});

describe("asking Bigfish to stop", () => {
  it("is a post that says only so, however it is written", () => {
    for (const words of [
      "stop",
      " Stop!! ",
      "UNSUBSCRIBE",
      "Opt-out",
      "quit",
    ]) {
      expect(asksToStop(words)).toBeTruthy();
    }
  });

  it("is a post with one of the usual ways of saying so in it", () => {
    for (const words of [
      "Please stop replying to me.",
      "leave me alone, capybara",
      "Do not reply",
      "I said DON'T ANSWER",
    ]) {
      expect(asksToStop(words)).toBeTruthy();
    }
  });

  it("is not a post that only has the word in it", () => {
    for (const words of [
      "Does the tide ever stop?",
      "I could not stop laughing",
      "Is this the end of the jetty?",
      "",
    ]) {
      expect(asksToStop(words)).toBeFalsy();
    }
  });
});

describe("what is told of X on the island", () => {
  it("says who wrote to Bigfish, and what, between marks", () => {
    expect(
      newsOfMention({ handle: "sam", text: "hello from\nthe mainland!" }, 7)
    ).toStrictEqual({
      at: 7,
      kind: "mention",
      text: "@sam wrote to Bigfish on X: “hello from the mainland!”",
    });
  });

  it("says what Bigfish posted, with where it can be read", () => {
    const sent = { handle: null, post: "9001", text: "The tide is out." };

    expect(postLink("9001")).toBe("https://x.com/i/status/9001");
    expect(newsOfPost(sent, 7)).toStrictEqual({
      at: 7,
      kind: "posted",
      link: "https://x.com/i/status/9001",
      text: "Bigfish posted on X: “The tide is out.”",
    });
  });

  it("says who Bigfish answered", () => {
    const sent = { handle: "sam", post: "9002", text: "Hello, Sam." };

    expect(newsOfPost(sent, 7)).toMatchObject({
      link: "https://x.com/i/status/9002",
      text: "Bigfish answered @sam on X: “Hello, Sam.”",
    });
  });

  it("says that a post did not go, without its words or a link", () => {
    const sent = { handle: "sam", post: null, text: "Hello, Sam." };

    expect(newsOfPost(sent, 7)).toStrictEqual({
      at: 7,
      kind: "posted",
      text: "The phone could not send what Bigfish wrote for X.",
    });
  });
});

describe("tokens that are running out", () => {
  const tokens = { access: "a", expiresAt: 1_000_000, refresh: "r" };

  it("are renewed a few minutes before they do, and after", () => {
    expect(needsRenewing(tokens, 1_000_000 - RENEW_WITHIN_MS - 1)).toBeFalsy();
    expect(needsRenewing(tokens, 1_000_000 - RENEW_WITHIN_MS + 1)).toBeTruthy();
    expect(needsRenewing(tokens, 2_000_000)).toBeTruthy();
  });
});

describe("a look back over what was written before a sign-in", () => {
  const SINCE = Date.UTC(2026, 11, 7, 12);
  const HOUR_MS = 60 * MINUTE_MS;

  it("begins a whole number of hours before it, from one to a week of them", () => {
    expect(lookBackFrom(SINCE, 1)).toBe(SINCE - HOUR_MS);
    expect(lookBackFrom(SINCE, 3)).toBe(SINCE - 3 * HOUR_MS);
    expect(lookBackFrom(SINCE, 168)).toBe(SINCE - 168 * HOUR_MS);
    expect(
      [0, 169, 1.5, -2, Number.NaN].map((hours) => lookBackFrom(SINCE, hours))
    ).toStrictEqual([null, null, null, null, null]);
  });
});
