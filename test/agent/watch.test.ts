import { createScheduledController, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { CreatureAgent } from "../../src/server/creature-agent.ts";
import { loadLoop, saveLoop } from "../../src/server/db/store.ts";
import worker from "../../src/server/index.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Teller } from "../../src/server/watch.ts";
import { FAILURES_TOLD, TEST_LINE, WELL } from "../../src/server/watch.ts";
import type { AdminPage } from "../../src/world/admin.ts";
import { HOUR, MINUTE, nextDayAt } from "../../src/world/clock.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";

const ORIGIN = "http://pikku.test";

/** The secret the tests' configuration sets. */
const SECRET = "a-secret-only-the-tests-know";

/** What is sent when the day's money is spent, at whatever limit is configured. */
const SPENT = (): string =>
  `Bigfish has spent the day's $${Number(env.DAILY_BUDGET_DOLLARS).toFixed(2)}, and stays in bed until the first waking after the spending day ends, at midnight UTC.`;

/** A mind that cannot take a turn. */
const broken: Mind = {
  moderate: trustWords,
  takeTurn: () => Promise.reject(new Error("It broke.")),
};

/** A mind that stays where it is, a minute at a time. */
const idler: Mind = {
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    await act({
      action: { minutes: 1, type: "wait" },
      id: `idle-${observation.heartbeat}`,
    });

    return { thought: null };
  },
};

/** Somewhere for word to go that keeps what it is sent. */
const listener = () => {
  const lines: string[] = [];
  const taking = { yes: true };

  const teller: Teller = (line) => {
    lines.push(line);

    return Promise.resolve(taking.yes);
  };

  return { lines, taking, teller };
};

const asAdmin = (path: string, init: RequestInit = {}): Promise<Response> =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${SECRET}` },
    })
  );

describe("the watch kept over Bigfish", () => {
  it("sends word once when turns keep failing, and once when they come right", async () => {
    const { lines, teller } = listener();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("failing"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const { sql } = state.storage;
        agent.useTeller(teller);
        agent.useMind(broken);
        const morning = nextDayAt(Date.now());

        /** Beats when the next beat is due, until this many turns have failed. */
        const failUntil = async (failures: number): Promise<void> => {
          const loop = loadLoop(sql);

          if (loop === null || loop.failures >= failures) {
            return;
          }

          await agent.beatAt(Math.max(loop.nextBeatAt, morning));
          await failUntil(failures);
        };

        await failUntil(FAILURES_TOLD - 1);
        await agent.watch();
        const early = [...lines];
        await failUntil(FAILURES_TOLD);
        await agent.watch();
        await agent.watch();
        const failing = [...lines];
        const seen = agent.readAdmin()?.watch;
        agent.useMind(idler);
        await agent.beatAt(loadLoop(sql)?.nextBeatAt ?? morning);
        await agent.watch();
        await agent.watch();

        return { early, failing, seen };
      }
    );

    const told =
      "Bigfish's mind has failed 5 turns in a row, so Bigfish is doing nothing. The last one said: It broke.";

    expect(result.early).toStrictEqual([]);
    expect(result.failing).toStrictEqual([told]);
    expect(result.seen).toStrictEqual({ tells: true, trouble: told });
    expect(lines).toStrictEqual([told, WELL]);
  });

  it("sends word once when it is asked to look twice at the same time", async () => {
    const { lines, teller } = listener();

    const seen = await runInDurableObject(
      env.CreatureAgent.getByName("looked-at-twice"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const { sql } = state.storage;
        agent.useTeller(teller);
        const real = Date.now();
        const loop = loadLoop(sql);

        if (loop !== null) {
          saveLoop(sql, { ...loop, nextBeatAt: real - 12 * MINUTE });
        }

        // The cron and an admin's page may both ask before word has gone.
        await Promise.all([agent.watch(real), agent.watch(real)]);
        // The first look is over, so the next one is a look of its own.
        await agent.watch(real);

        return agent.readAdmin()?.watch;
      }
    );

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("heartbeat");
    expect(seen).toStrictEqual({ tells: true, trouble: lines[0] });
  });

  it("sends word of a heartbeat that has stopped, again if it did not get through", async () => {
    const { lines, taking, teller } = listener();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("stalled"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const { sql } = state.storage;
        agent.useTeller(teller);
        const real = Date.now();
        const loop = loadLoop(sql);

        if (loop !== null) {
          saveLoop(sql, { ...loop, nextBeatAt: real - 12 * MINUTE });
        }

        taking.yes = false;
        await agent.watch(real);
        taking.yes = true;
        await agent.watch(real);
        await agent.watch(real);
        const told = [...lines];
        // A paused Bigfish is as its keeper left it, and is not watched.
        agent.pause();
        await agent.watch(real + HOUR);

        return { page: agent.readAdmin(), told };
      }
    );

    const told =
      "Bigfish's heartbeat is 12 分钟 overdue. Nothing on the island is moving.";

    expect(result.told).toStrictEqual([told, told]);
    expect(lines).toStrictEqual([told, told]);
    expect(result.page?.watch).toStrictEqual({ tells: true, trouble: null });
  });

  it("sends word when the day's money is spent", async () => {
    const { lines, teller } = listener();

    const seen = await runInDurableObject(
      env.CreatureAgent.getByName("spent"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useTeller(teller);
        const real = Date.now();
        // A turn that cost more than a whole day is allowed.
        state.storage.sql.exec(
          `INSERT INTO turns (
             heartbeat, at, real_at, ms, ok, input_tokens, cached_tokens,
             output_tokens, reasoning_tokens, dollars
           ) VALUES (0, ?, ?, 0, 1, 0, 0, 0, 0, 1000)`,
          real,
          real
        );
        await agent.watch(real);
        await agent.watch(real);

        return agent.readAdmin()?.watch;
      }
    );

    expect(lines).toStrictEqual([SPENT()]);
    expect(seen).toStrictEqual({ tells: true, trouble: SPENT() });
  });

  it("sends a test line when asked, and says if it was taken", async () => {
    const { lines, taking, teller } = listener();

    const answers = await runInDurableObject(
      env.CreatureAgent.getByName("tried"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        const off = await agent.testAlert();
        agent.useTeller(teller);
        const taken = await agent.testAlert();
        taking.yes = false;
        const unsent = await agent.testAlert();

        return [off, taken, unsent];
      }
    );

    expect(answers).toStrictEqual([
      { ok: false, why: "off" },
      { ok: true },
      { ok: false, why: "unsent" },
    ]);
    expect(lines).toStrictEqual([TEST_LINE, TEST_LINE]);
  });
});

describe("the Worker's cron", () => {
  it("has the world look itself over, and send word of what it finds", async () => {
    const { lines, teller } = listener();
    // Before there is anywhere to send word, there is nothing to try.
    const off = await asAdmin("/api/admin/alert", { method: "POST" });

    await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useTeller(teller);
        const real = Date.now();
        // A turn that cost more than a whole day is allowed.
        state.storage.sql.exec(
          `INSERT INTO turns (
             heartbeat, at, real_at, ms, ok, input_tokens, cached_tokens,
             output_tokens, reasoning_tokens, dollars
           ) VALUES (0, ?, ?, 0, 1, 0, 0, 0, 0, 1000)`,
          real,
          real
        );
      }
    );

    await worker.scheduled(
      createScheduledController({ cron: "*/5 * * * *" }),
      env
    );

    const tried = await asAdmin("/api/admin/alert", { method: "POST" });
    const shown = await asAdmin("/api/admin");
    const page = await shown.json<AdminPage>();

    expect([off.status, tried.status]).toStrictEqual([409, 200]);
    await expect(off.json()).resolves.toStrictEqual({ ok: false, why: "off" });
    expect(lines).toStrictEqual([SPENT(), TEST_LINE]);
    expect(page.watch).toStrictEqual({ tells: true, trouble: SPENT() });
  });
});
