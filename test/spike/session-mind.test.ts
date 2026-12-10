import { describe, expect, it } from "bun:test";

import { createBudget } from "../../scripts/spike/budget.ts";
import {
  BudgetSpentError,
  createSessionMind,
} from "../../scripts/spike/session-mind.ts";
import type { Act } from "../../src/server/mind/mind.ts";
import { observe } from "../../src/server/mind/observation.ts";
import { DAY_MS } from "../../src/world/clock.ts";
import { createWorld } from "../../src/world/world.ts";
import type { Answer } from "../fake-agents-api.ts";
import { createFakeApi } from "../fake-agents-api.ts";

const PRICE = { cached: 0.05, input: 1, output: 5 };

const START = 200 * DAY_MS;

/** What Bigfish is shown at the Hollow, with nothing new to hear of. */
const OBSERVATION = observe(createWorld(7, START), START, 1, []);

/** A pretend Bigfish who always sets off for the Leafy Patch. */
const walker = (): Answer => ({
  call: { args: { place: "patch" }, name: "go_to" },
  text: JSON.stringify({ thought: "Off to the patch." }),
});

/** A world that lets Bigfish do whatever is asked. */
const letting: Act = () => ({
  ok: true,
  summary: "正往绿荫地走去.",
});

/** A world that breaks when asked to do anything. */
const breaking: Act = () => {
  throw new Error("The world fell over.");
};

/** A mind of the tool kind on a pretend API, with this much to spend. */
const setUp = (dollars = 1) => {
  const api = createFakeApi({ respond: walker });
  const lines: string[] = [];

  const mind = createSessionMind({
    budget: createBudget(dollars),
    client: api.client,
    effort: "low",
    keepSessions: false,
    kind: "tool",
    log: (line) => {
      lines.push(line);
    },
    model: "gpt-6.1-terra",
    price: PRICE,
    rotateAtTokens: 20_000,
    timeoutMs: 5000,
  });

  return { api, lines, mind };
};

describe("the mind under test", () => {
  it("takes no turn once the budget for the run is spent", async () => {
    const { api, mind } = setUp(0);
    const turn = mind.takeTurn(OBSERVATION, letting);

    await expect(turn).rejects.toBeInstanceOf(BudgetSpentError);
    await expect(turn).rejects.toMatchObject({
      message: "The budget for this run is spent.",
      name: "BudgetSpentError",
    });
    expect(api.created.size).toBe(0);
    expect(mind.samples).toStrictEqual([]);
  });

  it("calls off a turn left waiting on a tool before removing its session", async () => {
    const { api, mind } = setUp();

    await expect(mind.takeTurn(OBSERVATION, breaking)).rejects.toThrow(
      "The world fell over."
    );
    await mind.close();

    expect(mind.samples[0]).toMatchObject({
      error: "Error: The world fell over.",
      ok: false,
    });
    expect(api.cancelled).toStrictEqual(["sess_1"]);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(mind.sessions).toMatchObject([{ id: "sess_1", limitCents: 100 }]);
  });

  it("still writes up a session it could not read back", async () => {
    const { api, lines, mind } = setUp();
    await mind.takeTurn(OBSERVATION, letting);

    // The session goes behind the mind's back, as one removed by hand would.
    await api.client.beta.agents.sessions.delete("sess_1");
    await mind.close();

    expect(lines.at(-1)).toBe(
      "  could not tidy session sess_1: not_found: 404 No session sess_1."
    );
    expect(mind.sessions).toMatchObject([
      { consumedCents: null, id: "sess_1", reportedUsage: null, turns: 1 },
    ]);
    expect(mind.sessions[0]?.usage.input).toBe(6000);
  });
});
