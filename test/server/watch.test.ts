import { describe, expect, it } from "bun:test";

import type { Vitals } from "../../src/server/watch.ts";
import {
  FAILURES_TOLD,
  STALLED_MS,
  describeTrouble,
  isTrouble,
  lookIn,
  readWebhook,
  tell,
  tellerFor,
  troubleOf,
} from "../../src/server/watch.ts";
import { MINUTE } from "../../src/world/clock.ts";

/** A world with nothing wrong with it, but for what is given. */
const vitals = (part: Partial<Vitals> = {}): Vitals => ({
  budget: 10,
  error: null,
  failures: 0,
  overdueMs: 0,
  spent: false,
  ...part,
});

describe("what the watch makes of a world", () => {
  it("is nothing, while turns are taken and there is money", () => {
    expect([
      troubleOf(vitals()),
      troubleOf(vitals({ failures: FAILURES_TOLD - 1 })),
      troubleOf(vitals({ overdueMs: STALLED_MS - 1 })),
    ]).toStrictEqual([null, null, null]);
  });

  it("is each trouble there is, at the point it becomes one", () => {
    expect([
      troubleOf(vitals({ failures: FAILURES_TOLD })),
      troubleOf(vitals({ spent: true })),
      troubleOf(vitals({ overdueMs: STALLED_MS })),
    ]).toStrictEqual(["mind", "spent", "stalled"]);
  });

  it("is the worst of them, when there is more than one", () => {
    const failing = { failures: FAILURES_TOLD, spent: true };

    expect([
      troubleOf(vitals(failing)),
      troubleOf(vitals({ ...failing, overdueMs: STALLED_MS })),
    ]).toStrictEqual(["mind", "stalled"]);
  });

  it("knows a trouble by its name, as it is kept", () => {
    expect([
      isTrouble("mind"),
      isTrouble("spent"),
      isTrouble("stalled"),
      isTrouble("well"),
      isTrouble(""),
    ]).toStrictEqual([true, true, true, false, false]);
  });
});

describe("what the watch says is wrong", () => {
  it("is how many turns failed, and what the last of them said", () => {
    const failing = vitals({
      error: "401 Incorrect API key provided.\nCheck the key.",
      failures: 7,
    });

    expect([
      describeTrouble("mind", failing),
      describeTrouble("mind", { ...failing, error: null }),
    ]).toStrictEqual([
      "Bigfish's mind has failed 7 turns in a row, so Bigfish is doing nothing. The last one said: 401 Incorrect API key provided. Check the key.",
      "Bigfish's mind has failed 7 turns in a row, so Bigfish is doing nothing.",
    ]);
  });

  it("cuts a long account of a failure short", () => {
    const said = describeTrouble(
      "mind",
      vitals({ error: "word ".repeat(200), failures: 5 })
    );

    expect(said.length).toBeLessThan(300);
  });

  it("is the money that was spent, and how long Bigfish stays in bed", () => {
    expect([
      describeTrouble("spent", vitals({ spent: true })),
      describeTrouble("spent", vitals({ budget: 2.5, spent: true })),
    ]).toStrictEqual([
      "Bigfish has spent the day's $10.00, and stays in bed until the first waking after the spending day ends, at midnight UTC.",
      "Bigfish has spent the day's $2.50, and stays in bed until the first waking after the spending day ends, at midnight UTC.",
    ]);
  });

  it("is how long the heartbeat has been stopped", () => {
    expect([
      describeTrouble("stalled", vitals({ overdueMs: 12 * MINUTE })),
      describeTrouble("stalled", vitals({ overdueMs: 150 * MINUTE })),
    ]).toStrictEqual([
      "Bigfish's heartbeat is 12 分钟 overdue. Nothing on the island is moving.",
      "Bigfish's heartbeat is 2.5 小时 overdue. Nothing on the island is moving.",
    ]);
  });
});

describe("the address word is sent to", () => {
  it("is a whole address reached over HTTPS, and nothing else", () => {
    expect([
      readWebhook("https://hooks.example/services/abc")?.href,
      readWebhook("http://hooks.example/services/abc"),
      readWebhook("hooks.example/services/abc"),
      readWebhook(""),
      readWebhook(undefined),
    ]).toStrictEqual([
      "https://hooks.example/services/abc",
      null,
      null,
      null,
      null,
    ]);
  });
});

/** What a pretend address was sent. */
interface Sent {
  url: string;
  method: string;
  type: string | null;
  body: string;
}

/** An address that keeps what it is sent, and answers as it is told to. */
const address = (status: number) => {
  const sent: Sent[] = [];

  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push({
      body: await request.text(),
      method: request.method,
      type: request.headers.get("Content-Type"),
      url: request.url,
    });

    return new Response("ok", { status });
  };

  return { send, sent };
};

const refuse: typeof fetch = () => Promise.reject(new Error("fetch failed"));

const TO = new URL("https://hooks.example/services/abc");

describe("sending word", () => {
  it("posts the line as JSON, under the name a webhook takes it by", async () => {
    const { send, sent } = address(200);
    const taken = await tell(TO, "Bigfish is well again.", send);

    expect(taken).toBeTruthy();
    expect(sent).toStrictEqual([
      {
        body: JSON.stringify({ text: "Bigfish is well again." }),
        method: "POST",
        type: "application/json",
        url: "https://hooks.example/services/abc",
      },
    ]);
  });

  it("says when the line was not taken, or the address was not there", async () => {
    const gone = await tell(TO, "A line.", address(404).send);
    const broken = await tell(TO, "A line.", address(500).send);
    const unreached = await tell(TO, "A line.", refuse);

    expect([gone, broken, unreached]).toStrictEqual([false, false, false]);
  });
});

describe("what sends word", () => {
  it("is there only when an address to send to is set", async () => {
    const { send, sent } = address(200);
    const teller = tellerFor("https://hooks.example/services/abc", send);
    const taken = await teller?.("A line.");

    expect([
      tellerFor(undefined, send),
      tellerFor("http://hooks.example/services/abc", send),
    ]).toStrictEqual([null, null]);
    expect(taken).toBeTruthy();
    expect(sent.map(({ body, url }) => [url, body])).toStrictEqual([
      [
        "https://hooks.example/services/abc",
        JSON.stringify({ text: "A line." }),
      ],
    ]);
  });
});

/** A world that cannot be asked this many times, and then can. */
const world = (failures: number) => {
  const asked = { times: 0 };

  const look = (): Promise<void> => {
    asked.times += 1;

    return asked.times > failures
      ? Promise.resolve()
      : Promise.reject(new Error("The world would not start."));
  };

  return { asked, look };
};

/** Somewhere for word to go that keeps what it is sent. */
const listener = () => {
  const lines: string[] = [];

  return {
    lines,
    teller: (line: string): Promise<boolean> => {
      lines.push(line);

      return Promise.resolve(true);
    },
  };
};

describe("the cron's look", () => {
  it("asks the world once, and says nothing, when the world answers", async () => {
    const { asked, look } = world(0);
    const { lines, teller } = listener();
    await lookIn(look, teller);

    expect([asked.times, lines]).toStrictEqual([1, []]);
  });

  it("asks once more when the world does not answer, as after a deploy", async () => {
    const { asked, look } = world(1);
    const { lines, teller } = listener();
    await lookIn(look, teller);

    expect([asked.times, lines]).toStrictEqual([2, []]);
  });

  it("says so itself when the world cannot be asked at all", async () => {
    const { asked, look } = world(5);
    const { lines, teller } = listener();
    await lookIn(look, teller);
    await lookIn(look, null);

    expect(asked.times).toBe(4);
    expect(lines).toStrictEqual([
      "Bigfish's world did not answer when asked how it is, so nothing on the island is moving. It said: The world would not start.",
    ]);
  });
});
