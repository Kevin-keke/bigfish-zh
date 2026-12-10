import { describe, expect, it } from "bun:test";

import type { Command, Context } from "../../scripts/admin/commands.ts";
import { isCommand, run } from "../../scripts/admin/commands.ts";
import { A_NOTE, A_PAGE } from "./fixtures.ts";

const ORIGIN = "https://bigfish.example";
const SECRET = "a-long-enough-secret";

/** What a pretend Bigfish was sent. */
interface Sent {
  url: string;
  method: string;
  secret: string | null;
  body: string | null;
}

/** A pretend Bigfish that answers everything the same way, and keeps what came. */
const pikku = (status: number, body: string) => {
  const sent: Sent[] = [];

  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init);

    sent.push({
      body: request.body === null ? null : await request.text(),
      method: request.method,
      secret: request.headers.get("Authorization"),
      url: request.url,
    });

    return new Response(body, { status });
  };

  const context: Context = {
    send,
    target: { origin: ORIGIN, secret: SECRET },
    zone: "UTC",
  };

  return { context, sent };
};

/** Runs a command against a pretend Bigfish, with the words that follow it. */
const asking = async (
  command: Command,
  answer: { status: number; body: string },
  words: string[] = [],
  limit?: string
) => {
  const { context, sent } = pikku(answer.status, answer.body);
  const outcome = await run(command, { limit, words }, context);

  return { outcome, sent };
};

/** What a Bigfish answers with, as it comes over the wire. */
const PAGE = JSON.stringify(A_PAGE);
const GIFTS = JSON.stringify({ gifts: [A_NOTE], total: 9 });
const REMOVED = JSON.stringify({ gift: A_NOTE, lines: 1, ok: true });
const no = (why: string): string => JSON.stringify({ ok: false, why });

describe("the admin commands", () => {
  it("are the eight there are", () => {
    expect(
      [
        "status",
        "gifts",
        "remove-gift",
        "pause",
        "resume",
        "happen",
        "test-alert",
        "look-back",
      ].every((name) => isCommand(name))
    ).toBeTruthy();
    expect([isCommand("delete"), isCommand(undefined)]).toStrictEqual([
      false,
      false,
    ]);
  });

  it("each ask one thing of a Bigfish, carrying the secret", async () => {
    const ok = { body: PAGE, status: 200 };

    const asked = await Promise.all([
      asking("status", ok),
      asking("pause", ok),
      asking("resume", ok),
    ]);

    expect(asked.map(({ sent }) => sent)).toStrictEqual([
      [
        {
          body: null,
          method: "GET",
          secret: `Bearer ${SECRET}`,
          url: `${ORIGIN}/api/admin`,
        },
      ],
      [
        {
          body: null,
          method: "POST",
          secret: `Bearer ${SECRET}`,
          url: `${ORIGIN}/api/admin/pause`,
        },
      ],
      [
        {
          body: null,
          method: "POST",
          secret: `Bearer ${SECRET}`,
          url: `${ORIGIN}/api/admin/resume`,
        },
      ],
    ]);
    expect(asked[0]?.outcome).toMatchObject({ answer: A_PAGE, ok: true });
    expect(asked[0]?.outcome.said).toContain(
      "Doing: Watching the frogs at the Hollow"
    );
  });
});

describe("the command that lists gifts", () => {
  it("asks for the latest, or for as many as it is told", async () => {
    const ok = { body: GIFTS, status: 200 };
    const plain = await asking("gifts", ok);
    const five = await asking("gifts", ok, [], "5");
    const lots = await asking("gifts", ok, [], "lots");

    expect([
      plain.sent.map(({ url }) => url),
      five.sent.map(({ url }) => url),
      lots.sent,
    ]).toStrictEqual([
      [`${ORIGIN}/api/admin/gifts`],
      [`${ORIGIN}/api/admin/gifts?limit=5`],
      [],
    ]);
    expect(plain.outcome.said).toContain("The latest 1 of 9 left at");
    expect(lots.outcome).toStrictEqual({
      ok: false,
      said: "--limit is a whole number from 1 to 100.",
    });
  });
});

describe("the command that removes a gift", () => {
  it("asks for it by its ID, and says what went", async () => {
    const { outcome, sent } = await asking(
      "remove-gift",
      { body: REMOVED, status: 200 },
      [` ${A_NOTE.id} `]
    );

    expect(sent).toStrictEqual([
      {
        body: JSON.stringify({ id: A_NOTE.id }),
        method: "POST",
        secret: `Bearer ${SECRET}`,
        url: `${ORIGIN}/api/admin/gifts/remove`,
      },
    ]);
    expect(outcome.ok).toBeTruthy();
    expect(outcome.said).toContain(
      "Removed from https://bigfish.example: a note from Sam at 码头. It was kept."
    );
  });

  it("says so when there is no such gift, or it has gone already", async () => {
    const unknown = await asking(
      "remove-gift",
      { body: no("unknown"), status: 404 },
      ["no-such-gift"]
    );

    const gone = await asking(
      "remove-gift",
      { body: no("removed"), status: 409 },
      [A_NOTE.id]
    );

    const unnamed = await asking("remove-gift", { body: "", status: 200 });

    expect([
      unknown.outcome.said,
      gone.outcome.said,
      unnamed.outcome.said,
    ]).toStrictEqual([
      "No gift has that ID. `gifts` lists them with their IDs.",
      "That gift has already been removed.",
      "Say which gift, by its ID. `gifts` lists them with their IDs.",
    ]);
    expect([
      unknown.outcome.ok,
      gone.outcome.ok,
      unnamed.outcome.ok,
      unnamed.sent.length,
    ]).toStrictEqual([false, false, false, 0]);
  });

  it("says there is nothing to remove of a try that was turned away at the door", async () => {
    const { outcome } = await asking(
      "remove-gift",
      { body: no("refused"), status: 409 },
      ["a-refused-try"]
    );

    expect(outcome.said).toBe(
      "That was turned away at the door, so nothing of it is on the island to remove."
    );
    expect(outcome.ok).toBeFalsy();
  });
});

describe("the command that makes something happen", () => {
  it("sends the sentence, and says what came of it", async () => {
    const happened = await asking(
      "happen",
      {
        body: JSON.stringify({ ok: true, text: "A boat went past." }),
        status: 200,
      },
      ["A", "boat", "went", "past."]
    );

    const unfit = await asking("happen", { body: no("unfit"), status: 422 }, [
      "Something unkind.",
    ]);

    const long = await asking("happen", { body: no("long"), status: 422 }, [
      "A crate washed up. ".repeat(40),
    ]);

    expect(happened.sent.map(({ body, url }) => [url, body])).toStrictEqual([
      [
        `${ORIGIN}/api/admin/event`,
        JSON.stringify({ text: "A boat went past." }),
      ],
    ]);
    expect([
      happened.outcome.said,
      unfit.outcome.said,
      long.outcome.said,
    ]).toStrictEqual([
      "It happened at https://bigfish.example, and Bigfish is told at the next turn: “A boat went past.”",
      "That is not something that can happen on the island.",
      "That is too long. Say what happens in 200 characters or fewer.",
    ]);
  });
});

describe("the command that tries the way word of trouble goes", () => {
  it("asks for a test line, and says whether it was sent", async () => {
    const sent = await asking("test-alert", {
      body: JSON.stringify({ ok: true }),
      status: 200,
    });

    const off = await asking("test-alert", { body: no("off"), status: 409 });

    const unsent = await asking("test-alert", {
      body: no("unsent"),
      status: 502,
    });

    expect(sent.sent.map(({ method, url }) => [method, url])).toStrictEqual([
      ["POST", `${ORIGIN}/api/admin/alert`],
    ]);
    expect([sent.outcome.ok, off.outcome.ok, unsent.outcome.ok]).toStrictEqual([
      true,
      false,
      false,
    ]);
    expect([
      sent.outcome.said,
      off.outcome.said,
      unsent.outcome.said,
    ]).toStrictEqual([
      "https://bigfish.example sent a test line to where word of trouble goes. Check that it arrived.",
      "https://bigfish.example has nowhere to send word: ALERT_WEBHOOK_URL is not set there, or is not an HTTPS address.",
      "https://bigfish.example could not send it: the address set as ALERT_WEBHOOK_URL did not take it.",
    ]);
  });
});

describe("the command that has Bigfish read back over what was written on X", () => {
  /** Midday and three in the afternoon, on the day Bigfish was signed in. */
  const AGREED = JSON.stringify({
    from: Date.UTC(2026, 11, 7, 12),
    ok: true,
    until: Date.UTC(2026, 11, 7, 15),
  });

  it("sends the hours, and says what will be read", async () => {
    const agreed = await asking("look-back", { body: AGREED, status: 200 }, [
      "3",
    ]);

    expect(
      agreed.sent.map(({ body, method, url }) => [method, url, body])
    ).toStrictEqual([
      ["POST", `${ORIGIN}/api/admin/x/look-back`, JSON.stringify({ hours: 3 })],
    ]);
    expect(agreed.outcome.ok).toBeTruthy();
    expect(agreed.outcome.said).toBe(
      [
        "https://bigfish.example will read what was written to Bigfish on X between 7 Dec, 12:00 and 7 Dec, 15:00, when it was signed in.",
        "It asks X the next time it looks, for the 10 written last in that time at most. Each is checked and judged as anything written to Bigfish is, and what is kept is told to Bigfish.",
        "The status shows what has been read from X today, and what is waiting for an answer.",
      ].join("\n")
    );
  });

  it("says so when the hours are no good, or Bigfish is not signed in", async () => {
    const refusal = { body: no("hours"), status: 422 };
    const none = await asking("look-back", refusal);
    const words = await asking("look-back", refusal, ["a few"]);

    const off = await asking("look-back", { body: no("off"), status: 409 }, [
      "3",
    ]);

    const other = await asking("look-back", { body: no("busy"), status: 409 }, [
      "3",
    ]);

    expect([none.sent[0]?.body, words.sent[0]?.body]).toStrictEqual([
      JSON.stringify({ hours: 0 }),
      JSON.stringify({ hours: null }),
    ]);
    expect(
      [none, words, off, other].map(({ outcome }) => outcome.ok)
    ).toStrictEqual([false, false, false, false]);
    expect([
      none.outcome.said,
      off.outcome.said,
      other.outcome.said,
    ]).toStrictEqual([
      "Say how many hours before the sign-in to read back over: a whole number, from 1 to 168.",
      "https://bigfish.example is not signed in to X, so there is nothing to read back over.",
      "https://bigfish.example will not look back: busy.",
    ]);
  });

  it("says so when a Bigfish will not answer it", async () => {
    const wrong = await asking(
      "look-back",
      { body: "Unauthorized", status: 401 },
      ["3"]
    );

    expect(wrong.outcome).toStrictEqual({
      ok: false,
      said: "https://bigfish.example did not take the admin secret. Check that it is that Bigfish's own.",
    });
  });
});

describe("a Bigfish that will not answer the admin commands", () => {
  it("is said to have refused, without the secret being repeated", async () => {
    const wrong = await asking("status", { body: "Unauthorized", status: 401 });
    const none = await asking("gifts", { body: "Not found", status: 404 });
    const broken = await asking("pause", { body: "Oops", status: 500 });

    const said = [wrong.outcome.said, none.outcome.said, broken.outcome.said];

    expect(said).toStrictEqual([
      "https://bigfish.example did not take the admin secret. Check that it is that Bigfish's own.",
      "https://bigfish.example has no admin requests: no admin secret is set there, or it is not a Bigfish.",
      "https://bigfish.example answered 500.",
    ]);
    expect(said.join("\n")).not.toContain(SECRET);
  });

  it("is said to have refused the commands that change things, too", async () => {
    const removal = await asking(
      "remove-gift",
      { body: "Unauthorized", status: 401 },
      [A_NOTE.id]
    );

    const happening = await asking(
      "happen",
      { body: "Not found", status: 404 },
      ["A boat went past."]
    );

    const alert = await asking("test-alert", { body: "Oops", status: 500 });

    expect([removal.outcome, happening.outcome, alert.outcome]).toStrictEqual([
      {
        ok: false,
        said: "https://bigfish.example did not take the admin secret. Check that it is that Bigfish's own.",
      },
      {
        ok: false,
        said: "https://bigfish.example has no admin requests: no admin secret is set there, or it is not a Bigfish.",
      },
      { ok: false, said: "https://bigfish.example answered 500." },
    ]);
    expect([
      removal.sent.length,
      happening.sent.length,
      alert.sent.length,
    ]).toStrictEqual([1, 1, 1]);
  });

  it("is said to be out of reach when nothing answers at all", async () => {
    const context: Context = {
      send: () => Promise.reject(new Error("fetch failed")),
      target: { origin: ORIGIN, secret: SECRET },
    };

    await expect(
      run("status", { limit: undefined, words: [] }, context)
    ).resolves.toStrictEqual({
      ok: false,
      said: "https://bigfish.example could not be reached: fetch failed",
    });
  });

  it("does not repeat the secret, whatever is said of why a request failed", async () => {
    const context: Context = {
      send: () =>
        Promise.reject(
          new Error(`"Bearer ${SECRET}" is an invalid header value.`)
        ),
      target: { origin: ORIGIN, secret: SECRET },
    };

    const outcome = await run(
      "status",
      { limit: undefined, words: [] },
      context
    );

    expect(outcome.said).toBe(
      'https://bigfish.example could not be reached: "Bearer (the admin secret)" is an invalid header value.'
    );
  });
});
