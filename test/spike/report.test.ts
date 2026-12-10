import { describe, expect, it } from "bun:test";

import type { Rehearsal } from "../../scripts/spike/rehearsal.ts";
import type { Results } from "../../scripts/spike/report.ts";
import { renderReport, summarise, table } from "../../scripts/spike/report.ts";
import type { TurnSample } from "../../scripts/spike/session-mind.ts";

const sample = (
  turn: number,
  fields: Partial<TurnSample> = {}
): TurnSample => ({
  accepted: true,
  action: "use_place",
  actionMs: 1000 + turn * 10,
  calls: 1,
  createdMs: 200,
  dollars: 0.002,
  endedMs: 2000 + turn * 100,
  error: null,
  idleMs: 2100 + turn * 100,
  items: { message: 1 },
  ok: true,
  session: 1,
  thought: `Thought ${turn}.`,
  turn,
  turnInSession: turn,
  usage: { cached: 9000, input: 10_000, output: 50, reasoning: 20 },
  ...fields,
});

const rehearsal = (samples: TurnSample[]): Rehearsal => ({
  effort: "low",
  model: "gpt-6.1-terra",
  samples,
  sessions: [
    {
      consumedCents: 1,
      dollars: 0.02,
      id: "sess_1",
      limitCents: 500,
      reportedUsage: null,
      turns: samples.length,
      usage: { cached: 0, input: 0, output: 0, reasoning: 0 },
    },
  ],
  kind: "tool",
  stopped: null,
});

const ten = Array.from({ length: 10 }, (_, index) => sample(index + 1));

/** A run that asked nothing, to which a test adds what it is about. */
const runWith = (fields: Partial<Results> = {}): Results => ({
  budget: 1,
  defaults: null,
  image: null,
  models: [],
  rehearsals: [],
  repeatCreate: null,
  runtime: "Node v24",
  spent: 0,
  startedAt: "2026-12-03T00:00:00.000Z",
  toolWait: null,
  turnsPerDay: 5000,
  webSearch: null,
  ...fields,
});

/** The space a table leaves between one column and the next. */
const GAP = /\s{2,}/u;

/** The rows of the table under a heading, each as its cells. */
const tableUnder = (report: string, heading: string): string[][] =>
  (report.split("\n\n").find((block) => block.startsWith(heading)) ?? "")
    .split("\n")
    .slice(3)
    .map((row) => row.split(GAP));

describe("summing up a rehearsal", () => {
  it("finds the middle and the slow end of how long turns took", () => {
    const summary = summarise(rehearsal(ten), 5000);

    expect(summary.turnMs).toStrictEqual({
      max: 3000,
      median: 2500,
      p95: 3000,
    });
    expect(summary.actionMs).toStrictEqual({ median: 1050, p95: 1100 });
    expect(summary.passesGate).toBeTruthy();
  });

  it("fails the gate when turns are too slow at the slow end", () => {
    const slow = [...ten.slice(0, 9), sample(10, { endedMs: 9000 })];

    expect(summarise(rehearsal(slow), 5000).passesGate).toBeFalsy();
  });

  it("projects a day's cost from the cost of a turn", () => {
    const summary = summarise(rehearsal(ten), 5000);

    expect(summary.dollarsPerTurn).toBeCloseTo(0.002, 10);
    expect(summary.dollarsPerDay).toBeCloseTo(10, 10);
    expect(summary.cachedShare).toBeCloseTo(0.9, 10);
    expect(summary.tokens).toStrictEqual({
      cached: 9000,
      input: 10_000,
      output: 50,
      reasoning: 20,
    });
  });

  it("counts failed turns, refusals and turns that ran too long", () => {
    const mixed = [
      sample(1),
      sample(2, { accepted: false }),
      sample(3, { endedMs: 26_000 }),
      sample(4, { endedMs: null, error: "Timed out.", ok: false, usage: null }),
    ];

    const summary = summarise(rehearsal(mixed), 5000);

    expect(summary).toMatchObject({ failed: 1, refused: 1, slow: 2, turns: 4 });
    // The failed turn's time is left out of the timings.
    expect(summary.turnMs.max).toBe(26_000);
  });

  it("copes with a rehearsal in which nothing worked", () => {
    const summary = summarise(rehearsal([]), 5000);

    expect(summary).toMatchObject({
      dollarsPerDay: 0,
      passesGate: false,
      turns: 0,
    });
    expect(summary.turnMs.median).toBeNaN();
  });
});

describe("the report", () => {
  it("lines a table up in columns", () => {
    expect(table(["A", "Long"], [["wide cell", "1"]])).toBe(
      ["A          Long", "---------  ----", "wide cell  1"].join("\n")
    );
  });

  it("answers each of the plan's questions", () => {
    const results: Results = {
      budget: 5,
      defaults: null,
      image: {
        error: null,
        items: {},
        ms: 900,
        text: "Red.",
        usage: null,
        worked: true,
      },
      models: [
        {
          accepted: true,
          error: null,
          model: "gpt-6.1-terra",
          ms: 1200,
          spend: { consumed: 0, limit: 500 },
          text: "ok",
          usage: { cached: 0, input: 2500, output: 5, reasoning: 0 },
        },
        {
          accepted: false,
          error: "model_not_found: 404 No such model.",
          model: "gpt-6.2-sol",
          ms: 300,
          spend: null,
          text: "",
          usage: null,
        },
      ],
      rehearsals: [rehearsal(ten)],
      repeatCreate: { error: null, sameSession: false },
      runtime: "Node v24",
      spent: 0.02,
      startedAt: "2026-12-03T00:00:00.000Z",
      toolWait: {
        accepted: true,
        error: null,
        statusAfterWait: "requires_action",
        text: "Back at four.",
        waitedSeconds: 180,
      },
      turnsPerDay: 5000,
      webSearch: null,
    };

    const report = renderReport(results);

    expect(report).toContain("gpt-6.2-sol    no");
    expect(report).toContain("2,500");
    expect(report).toContain("Web search with no sandbox: not tested.");
    expect(report).toContain('A picture in a message: yes, in 0.9s. "Red."');
    expect(report).toContain(
      'A late tool result: accepted. after 180s the session was "requires_action"'
    );
  });

  it("says what an ignored idempotency key means", () => {
    const report = renderReport({
      budget: 1,
      defaults: null,
      image: null,
      models: [],
      rehearsals: [],
      repeatCreate: { error: null, sameSession: false },
      runtime: "Node v24",
      spent: 0,
      startedAt: "2026-12-03T00:00:00.000Z",
      toolWait: null,
      turnsPerDay: 5000,
      webSearch: null,
    });

    expect(report).toContain("gave two sessions, so the key is ignored");
    expect(report).not.toContain("How long a heartbeat takes");
  });

  it("says what an honoured key means, and when it could not tell", () => {
    const label = "Creating a session twice with one idempotency key";

    const honoured = renderReport(
      runWith({ repeatCreate: { error: null, sameSession: true } })
    );

    const unsure = renderReport(
      runWith({
        repeatCreate: {
          error: "model_not_found: 404 No such model.",
          sameSession: null,
        },
      })
    );

    expect(honoured).toContain(
      `${label}: gave one session, so the key is honoured.`
    );
    expect(unsure).toContain(
      `${label}: could not tell. model_not_found: 404 No such model.`
    );
    expect(renderReport(runWith())).toContain(`${label}: not tested.`);
  });

  it("sets the model with every default left on beside the others", () => {
    const report = renderReport(
      runWith({
        defaults: {
          accepted: false,
          error: "server_error: It went wrong.",
          model: "gpt-6-luna",
          ms: 2100,
          spend: null,
          text: "",
          usage: null,
        },
        models: [
          {
            accepted: true,
            error: null,
            model: "gpt-6-luna",
            ms: 1200,
            spend: null,
            text: "ok",
            usage: { cached: 0, input: 2500, output: 5, reasoning: 0 },
          },
        ],
      })
    );

    expect(tableUnder(report, "Which models the API accepts")).toStrictEqual([
      ["gpt-6-luna", "yes", "1.2s", "2,500"],
      [
        "gpt-6-luna (all defaults on)",
        "no",
        "2.1s",
        "-",
        "server_error: It went wrong.",
      ],
    ]);
  });

  it("says why a question got no answer, or what was answered instead", () => {
    const report = renderReport(
      runWith({
        image: {
          error: null,
          items: {},
          ms: 900,
          text: " I see no image. ",
          usage: null,
          worked: false,
        },
        webSearch: {
          error: "server_error: It went wrong.",
          items: {},
          ms: 1500,
          text: "",
          usage: null,
          worked: false,
        },
      })
    );

    expect(report).toContain(
      "Web search with no sandbox: no, in 1.5s. server_error: It went wrong."
    );
    expect(report).toContain(
      'A picture in a message: no, in 0.9s. answered "I see no image."'
    );
  });

  it("says when a late tool result was not taken, or could not be tried", () => {
    const refused = renderReport(
      runWith({
        toolWait: {
          accepted: false,
          error: "not_found: 404 No session sess_1.",
          statusAfterWait: null,
          text: "",
          waitedSeconds: 180,
        },
      })
    );

    const untried = renderReport(
      runWith({
        toolWait: { error: "The model answered without calling the tool." },
      })
    );

    expect(refused).toContain(
      'A late tool result: not accepted. after 180s the session was "unknown". not_found: 404 No session sess_1.'
    );
    expect(untried).toContain(
      "A late tool result: could not be tested. The model answered without calling the tool."
    );
    expect(renderReport(runWith())).toContain(
      "A late tool result: not tested."
    );
  });

  it("gives the turns in a session, or a dash where none was opened", () => {
    const unopened: Rehearsal = {
      ...rehearsal([
        sample(1, { endedMs: null, error: "Timed out.", ok: false }),
      ]),
      sessions: [],
    };

    const report = renderReport(
      runWith({ rehearsals: [rehearsal(ten), unopened] })
    );

    const turnsPerSession = tableUnder(report, "What a heartbeat costs").map(
      (row) => row[7]
    );

    expect(turnsPerSession).toStrictEqual(["10", "-"]);
  });

  it("says why a rehearsal stopped short", () => {
    const short: Rehearsal = {
      ...rehearsal(ten.slice(0, 3)),
      stopped: "The budget ran out.",
    };

    expect(renderReport(runWith({ rehearsals: [short] }))).toContain(
      "gpt-6.1-terra, tool stopped after 3 turns: The budget ran out."
    );
  });

  it("sets its own sums beside the API's count, where the API gave one", () => {
    const counted = rehearsal(ten);

    const uncounted: Rehearsal = {
      ...counted,
      sessions: counted.sessions.map((session) => ({
        ...session,
        consumedCents: null,
      })),
    };

    expect(renderReport(runWith({ rehearsals: [counted] }))).toContain(
      "The rehearsals cost $0.0200 by our sums, and $0.0100 by the API's own count"
    );
    expect(renderReport(runWith({ rehearsals: [uncounted] }))).toContain(
      "The API did not report what the sessions spent."
    );
  });

  it("quotes some of what Bigfish thought and said", () => {
    const spoken = [
      sample(1),
      sample(2, { action: 'say "Morning, frogs."', thought: null }),
      sample(3),
    ];

    const report = renderReport(runWith({ rehearsals: [rehearsal(spoken)] }));

    expect(report).toEndWith(
      [
        "How Bigfish sounded",
        "gpt-6.1-terra, tool:",
        "  thought: Thought 1.",
        "  thought: Thought 3.",
        '  say "Morning, frogs."',
      ].join("\n")
    );
  });
});
