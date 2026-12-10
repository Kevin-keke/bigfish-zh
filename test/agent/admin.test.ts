import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { CreatureAgent } from "../../src/server/creature-agent.ts";
import type { Maker } from "../../src/server/jobs/maker.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { AdminPage } from "../../src/world/admin.ts";
import {
  AWAKE_MS,
  DAY_MS,
  HOUR,
  MINUTE,
  SLEEP_MS,
  nextDayAt,
  nextWakeAt,
} from "../../src/world/clock.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";

const ORIGIN = "http://pikku.test";

/** The secret the tests' configuration sets. */
const SECRET = "a-secret-only-the-tests-know";
const REAL_DAY = 86_400_000;

/** A mind that stays where it is, a minute at a time. */
const idler = (seen: Observation[]): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation);
    await act({
      action: { minutes: 1, type: "wait" },
      id: `idle-${observation.heartbeat}`,
    });

    return { thought: "Nothing doing." };
  },
});

/** A maker that only keeps a note of what it was asked to begin. */
const noting = (begun: string[]): Maker => ({
  begin: (what) => {
    begun.push(what);

    return Promise.resolve("sess_1");
  },
  check: () => Promise.resolve({ state: "going" }),
  stop: () =>
    Promise.resolve({
      dollars: 0,
      model: "maker-model",
      usage: { cached: 0, input: 0, output: 0, reasoning: 0 },
    }),
});

const asAdmin = (path: string, init: RequestInit = {}): Promise<Response> =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${SECRET}` },
    })
  );

describe("a paused Bigfish", () => {
  it("goes to bed, takes no turns and starts nothing that costs", async () => {
    const seen: Observation[] = [];
    const begun: string[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("paused"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(idler(seen));
        agent.useMaker(noting(begun));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const before = seen.length;
        const paused = agent.pause();
        await agent.beatAt(morning + 5 * MINUTE);
        await agent.beatAt(morning + 10 * MINUTE);
        state.storage.sql.exec(
          `INSERT INTO makes (call_id, day, at, real_at, what, status)
           VALUES ('held', 1, 0, 0, 'a boat', 'pending')`
        );
        agent.tendMake();
        await agent.whenMade();

        return {
          activity: agent.state?.creature.activity,
          before,
          makes: state.storage.sql
            .exec("SELECT status, error FROM makes")
            .toArray(),
          morning,
          page: agent.readAdmin(),
          paused,
          turns: seen.length,
        };
      }
    );

    expect(result.turns).toBe(result.before);
    expect(begun).toStrictEqual([]);
    expect(result.activity).toMatchObject({ kind: "sleeping" });
    expect(result.activity?.endsAt).toBeGreaterThan(
      result.morning + 20 * DAY_MS
    );
    expect([
      result.paused?.paused,
      result.page?.paused,
      result.makes,
    ]).toMatchObject([
      { since: expect.any(Number) },
      { since: result.paused?.paused?.since },
      [{ error: "There was nothing to make it with.", status: "failed" }],
    ]);
  });

  it("is woken at once when resumed by day, and takes turns again", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("paused"),
      async (agent: CreatureAgent) => {
        agent.useMind(idler(seen));
        const midmorning = nextDayAt(Date.now()) + 2 * HOUR;
        const page = await agent.resume(midmorning);
        const woken = agent.state?.creature.activity;
        await agent.beatAt(midmorning);

        return { midmorning, page, woken };
      }
    );

    expect(result.page?.paused).toBeNull();
    expect(result.woken).toMatchObject({ kind: "idle", placeId: "hollow" });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.news.map((event) => event.text)).toContain(
      "Bigfish 醒了过来。"
    );
  });

  it("is let up when the money comes back, if resumed with the day's spent", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("paused-and-spent"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(idler(seen));
        const morning = nextDayAt(Date.now());
        agent.pause();
        await agent.beatAt(morning);
        const kept = agent.state?.creature.activity.endsAt;
        const midmorning = morning + 2 * HOUR;
        // A turn that cost more than a whole day is allowed.
        state.storage.sql.exec(
          `INSERT INTO turns (
             heartbeat, at, real_at, ms, ok, input_tokens, cached_tokens,
             output_tokens, reasoning_tokens, dollars
           ) VALUES (0, ?, ?, 0, 1, 0, 0, 0, 0, 1000)`,
          midmorning,
          midmorning
        );
        const page = await agent.resume(midmorning);
        const activity = agent.state?.creature.activity;

        const wakes = nextWakeAt(
          Math.floor(midmorning / REAL_DAY) * REAL_DAY + REAL_DAY
        );

        await agent.beatAt(wakes - MINUTE);
        const early = seen.length;
        await agent.beatAt(wakes);

        return { activity, early, kept, morning, page, wakes };
      }
    );

    expect(result.kept).toBeGreaterThan(result.morning + 20 * DAY_MS);
    expect(result.page?.paused).toBeNull();
    expect(result.activity).toMatchObject({
      endsAt: result.wakes,
      kind: "sleeping",
    });
    expect([result.early, seen.length]).toStrictEqual([0, 1]);
  });

  it("sleeps on to the end of a sleep, when resumed in the middle of one", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("paused-overnight"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(idler([]));
        const morning = nextDayAt(Date.now());
        agent.pause();
        await agent.beatAt(morning);
        const kept = agent.state?.creature.activity.endsAt;
        await agent.resume(morning + AWAKE_MS + 10 * MINUTE);

        return { activity: agent.state?.creature.activity, kept, morning };
      }
    );

    expect(result.kept).toBeGreaterThan(result.morning + 20 * DAY_MS);
    expect(result.activity).toMatchObject({
      endsAt: result.morning + AWAKE_MS + SLEEP_MS,
      kind: "sleeping",
    });
  });
});

describe("something an admin makes happen", () => {
  it("is shown to viewers and told to Bigfish at the next turn", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("eventful"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(idler(seen));

        const answer = await agent.placeEvent(
          "  A crate\nwashed up at the Cove. "
        );

        const shown = agent.state?.events.at(-1);
        await agent.beatAt(nextDayAt(Date.now()));

        return { answer, shown };
      }
    );

    expect(result.answer).toStrictEqual({
      ok: true,
      text: "A crate washed up at the Cove.",
    });
    expect(result.shown).toMatchObject({
      kind: "happened",
      text: "A crate washed up at the Cove.",
    });
    expect(seen[0]?.news.map((event) => event.text)).toContain(
      "A crate washed up at the Cove."
    );
  });

  it("does not happen if it is nothing, runs long or is not fit to show", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("eventful"),
      async (agent: CreatureAgent) => {
        const before = agent.state?.events.length;
        const empty = await agent.placeEvent(" \n ");
        const long = await agent.placeEvent("A crate washed up. ".repeat(40));
        agent.useGiftChecks({
          picture: trustWords,
          words: () => Promise.resolve(false),
        });
        const unfit = await agent.placeEvent("Something foul.");

        return {
          after: agent.state?.events.length,
          before,
          empty,
          long,
          unfit,
        };
      }
    );

    expect(result.empty).toStrictEqual({ ok: false, why: "empty" });
    expect(result.long).toStrictEqual({ ok: false, why: "long" });
    expect(result.unfit).toStrictEqual({ ok: false, why: "unfit" });
    expect(result.after).toBe(result.before);
  });
});

describe("the turn log", () => {
  it("loses turns that are a week old, and keeps what they cost", async () => {
    // A day that no tick of the real clock will reach during the tests.
    const today = (Math.floor(Date.now() / REAL_DAY) + 400) * REAL_DAY;

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("tidy"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const { sql } = state.storage;

        const turn = (heartbeat: number, realAt: number, ok: number) => {
          sql.exec(
            `INSERT INTO turns (
               heartbeat, at, real_at, ms, ok, input_tokens, cached_tokens,
               output_tokens, reasoning_tokens, dollars
             ) VALUES (?, 0, ?, 0, ?, 1000, 900, 50, 0, 0.25)`,
            heartbeat,
            realAt,
            ok
          );
          sql.exec(
            `INSERT INTO actions (call_id, heartbeat, at, action, result)
             VALUES (?, ?, 0, '{}', '{}')`,
            `call-${heartbeat}`,
            heartbeat
          );
        };

        turn(1, today - 10 * REAL_DAY + 5, 1);
        turn(2, today - 10 * REAL_DAY + 6, 0);
        turn(3, today - 8 * REAL_DAY + 7, 1);
        turn(4, today - 7 * REAL_DAY + 8, 1);
        turn(5, today + 9, 1);
        const gone = agent.prune(today + 10);

        return {
          actions: sql
            .exec("SELECT heartbeat FROM actions ORDER BY heartbeat")
            .toArray(),
          again: agent.prune(today + 11),
          days: sql
            .exec(
              `SELECT day_start, turns, failed, input_tokens, dollars
               FROM turn_days ORDER BY day_start`
            )
            .toArray(),
          ever: agent.readAdmin()?.money.ever,
          gone,
          turns: sql
            .exec("SELECT heartbeat FROM turns ORDER BY heartbeat")
            .toArray(),
        };
      }
    );

    expect([result.gone, result.again]).toStrictEqual([3, 0]);
    expect(result.turns).toStrictEqual([{ heartbeat: 4 }, { heartbeat: 5 }]);
    expect(result.actions).toStrictEqual([{ heartbeat: 4 }, { heartbeat: 5 }]);
    expect(result.days).toStrictEqual([
      {
        day_start: today - 10 * REAL_DAY,
        dollars: 0.5,
        failed: 1,
        input_tokens: 2000,
        turns: 2,
      },
      {
        day_start: today - 8 * REAL_DAY,
        dollars: 0.25,
        failed: 0,
        input_tokens: 1000,
        turns: 1,
      },
    ]);
    expect(result.ever).toBeCloseTo(1.25);
  });
});

describe("the admin page", () => {
  it("is shown how the loop, the money and the sessions are", async () => {
    await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(idler([]));
        await agent.beatAt(nextDayAt(Date.now()));
      }
    );
    const shown = await asAdmin("/api/admin");
    const page = await shown.json<AdminPage>();

    expect(shown.headers.get("Cache-Control")).toBe("no-store");
    expect(page).toMatchObject({
      island: { clockScale: 1, day: 1 },
      loop: { failures: 0, lastTurn: { ok: true }, standIn: true },
      models: { mind: "none" },
      money: {
        budget: Number(env.DAILY_BUDGET_DOLLARS),
        spent: false,
        spentToday: 0,
      },
      paused: null,
      sessions: { making: null, mind: null },
    });
    expect(page.loop.turns).toBeGreaterThan(0);
    expect(page.money.dayEndsAt).toBeGreaterThan(page.now);
  });

  it("can pause Bigfish, resume Bigfish and make something happen", async () => {
    const paused = await asAdmin("/api/admin/pause", { method: "POST" });
    const resumed = await asAdmin("/api/admin/resume", { method: "POST" });

    const happened = await asAdmin("/api/admin/event", {
      body: JSON.stringify({ text: "The ferry sounded its horn twice." }),
      method: "POST",
    });

    const whilePaused = await paused.json<AdminPage>();
    const afterwards = await resumed.json<AdminPage>();

    expect(whilePaused.paused).not.toBeNull();
    expect(afterwards.paused).toBeNull();
    await expect(happened.json()).resolves.toStrictEqual({
      ok: true,
      text: "The ferry sounded its horn twice.",
    });
  });

  it("can be made to run faster, and to spend less in a day", async () => {
    const changed = await asAdmin("/api/admin/settings", {
      body: JSON.stringify({ budget: 2, clockScale: 24 }),
      method: "POST",
    });

    const page = await changed.json<AdminPage>();

    expect(changed.status).toBe(200);
    expect(changed.headers.get("Cache-Control")).toBe("no-store");
    expect(page.running).toStrictEqual({
      budget: 2,
      clockScale: 24,
      defaults: {
        budget: Number(env.DAILY_BUDGET_DOLLARS),
        clockScale: 1,
      },
    });
    expect(page.island.clockScale).toBe(24);
  });

  it("turns a setting that is no good away whole, and puts either back to the configuration", async () => {
    const refused = await asAdmin("/api/admin/settings", {
      body: JSON.stringify({ budget: -1 }),
      method: "POST",
    });

    expect(refused.status).toBe(422);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "budget",
    });

    const back = await asAdmin("/api/admin/settings", {
      body: JSON.stringify({ budget: null, clockScale: null }),
      method: "POST",
    });

    const restored = await back.json<AdminPage>();

    expect(restored.running).toStrictEqual({
      budget: Number(env.DAILY_BUDGET_DOLLARS),
      clockScale: 1,
      defaults: {
        budget: Number(env.DAILY_BUDGET_DOLLARS),
        clockScale: 1,
      },
    });
    expect(restored.island.clockScale).toBe(1);
  });

  it("is closed to anyone without the secret", async () => {
    const none = await exports.default.fetch(`${ORIGIN}/api/admin`);

    const wrong = await exports.default.fetch(
      new Request(`${ORIGIN}/api/admin/pause`, {
        headers: { Authorization: "Bearer a-secret-only-the-tests-knew" },
        method: "POST",
      })
    );

    const still = await asAdmin("/api/admin");
    const page = await still.json<AdminPage>();

    expect([none.status, wrong.status]).toStrictEqual([401, 401]);
    expect(page.paused).toBeNull();
  });
});
