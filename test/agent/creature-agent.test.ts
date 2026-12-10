import { setTimeout as sleep } from "node:timers/promises";

import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { REAL_DAY_MS, spendingDayStart } from "../../src/server/budget.ts";
import { CreatureAgent } from "../../src/server/creature-agent.ts";
import {
  loadMemory,
  loadQuestions,
  loadWorld,
  migrate,
  saveClock,
  saveLoop,
  saveMemory,
  saveQuestions,
  saveWorld,
  thoughtsOn,
} from "../../src/server/db/store.ts";
import { createLoop } from "../../src/server/heartbeat.ts";
import type { PendingTurn } from "../../src/server/heartbeat.ts";
import type { Read } from "../../src/server/jobs/reader.ts";
import type { Night, Slept } from "../../src/server/jobs/sleep.ts";
import type { JsonObject } from "../../src/server/json.ts";
import { emptyMemory } from "../../src/server/memory/memory.ts";
import type { Memory, MemoryState } from "../../src/server/memory/memory.ts";
import { emptyQuestions } from "../../src/server/memory/questions.ts";
import type { Question } from "../../src/server/memory/questions.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import { TurnError } from "../../src/server/mind/mind.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import { BROWSE_SECONDS, WATCH_SECONDS } from "../../src/world/activities.ts";
import {
  AWAKE_MS,
  DAY_MS,
  MINUTE,
  SLEEP_MS,
  nextDayAt,
} from "../../src/world/clock.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";
import type { ViewerState } from "../../src/world/viewer.ts";
import { createWorld } from "../../src/world/world.ts";

const ORIGIN = "http://pikku.test";
const AGENT_PATH = `/agents/creature-agent/${CREATURE_NAME}`;

/** A request to connect, as a viewer's is, with whatever headers beside. */
const connecting = (path: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    headers: { ...headers, Upgrade: "websocket" },
  });

const upgrade = (
  path: string,
  headers: Record<string, string> = {}
): Promise<Response> => exports.default.fetch(connecting(path, headers));

/**
 * The two ways the Agents SDK is told of a child to start inside an object:
 * more of the address, and a header of its own.
 */
const CHILD_PATH = `${AGENT_PATH}/sub/creature-agent/someone-else`;
const CHILD_HEADER = "x-cf-agents-subagent-url";

interface Frame {
  type: string;
  state?: ViewerState;
  now?: number;
}

/** Connects as a viewer and collects every frame the server sends. */
const connect = async () => {
  const response = await upgrade(AGENT_PATH);
  const socket = response.webSocket;

  if (!socket) {
    throw new Error(`Expected a WebSocket, got status ${response.status}.`);
  }

  const frames: Frame[] = [];
  socket.addEventListener("message", (event) => {
    // SAFETY: the agent is all that sends on this socket, and it sends
    // nothing but JSON objects that say their type.
    frames.push(JSON.parse(String(event.data)) as Frame);
  });
  socket.accept();

  return { frames, socket };
};

const frameOfType = async (frames: Frame[], type: string): Promise<Frame> => {
  const find = () => frames.find((frame) => frame.type === type);
  await expect.poll(find, { timeout: 2000 }).toBeDefined();
  const found = find();

  if (!found) {
    throw new Error(`No frame of type ${type} came.`);
  }

  return found;
};

const pikku = () => env.CreatureAgent.getByName(CREATURE_NAME);

/** The copies of the world that have been started inside the one there is. */
const copies = () =>
  runInDurableObject(pikku(), (agent: CreatureAgent) => agent.listSubAgents());

describe("the Worker", () => {
  it("only serves the one Bigfish", async () => {
    const response = await upgrade("/agents/creature-agent/someone-else");
    expect(response.status).toBe(404);
  });

  it("starts no second world inside the first, whatever the address goes on to say", async () => {
    const answers = await Promise.all([
      upgrade(CHILD_PATH),
      upgrade(`${AGENT_PATH}/`),
      upgrade(`${AGENT_PATH}/anything/else`),
    ]);

    expect(answers.map((answer) => answer.status)).toStrictEqual([
      404, 404, 404,
    ]);
    expect(answers.map((answer) => answer.webSocket)).toStrictEqual([
      null,
      null,
      null,
    ]);
    await expect(copies()).resolves.toStrictEqual([]);
  });

  it("believes none of the SDK's own headers from a visitor", async () => {
    const answers = await Promise.all([
      upgrade(AGENT_PATH, { [CHILD_HEADER]: `${ORIGIN}${CHILD_PATH}` }),
      upgrade(AGENT_PATH, { "x-agents-lifecycle-props": "e30" }),
    ]);

    expect(answers.map((answer) => answer.status)).toStrictEqual([404, 404]);
    await expect(copies()).resolves.toStrictEqual([]);
  });

  it("serves nothing over plain HTTP", async () => {
    const response = await exports.default.fetch(
      new Request(`${ORIGIN}${AGENT_PATH}`)
    );

    expect(response.status).toBe(404);
  });
});

/** The code a socket is closed with, once it has been. */
const closedWith = async (socket: WebSocket): Promise<number[]> => {
  const codes: number[] = [];
  socket.addEventListener("close", (event) => {
    codes.push(event.code);
  });
  socket.accept();
  await expect.poll(() => codes, { timeout: 2000 }).toHaveLength(1);

  return codes;
};

/** The SDK closes a connection that a `404` refused with this. */
const REFUSED = 4404;

describe("the one world, asked past the Worker for another", () => {
  it("refuses a child named in the address", async () => {
    const response = await pikku().fetch(connecting(CHILD_PATH));
    const socket = response.webSocket;

    if (!socket) {
      throw new Error(`Expected a WebSocket, got status ${response.status}.`);
    }

    await expect(closedWith(socket)).resolves.toStrictEqual([REFUSED]);
    await expect(copies()).resolves.toStrictEqual([]);
  });

  it("refuses a child named in the SDK's own header", async () => {
    const response = await pikku().fetch(
      connecting(AGENT_PATH, { [CHILD_HEADER]: `${ORIGIN}${CHILD_PATH}` })
    );

    expect(response.status).toBe(404);
    expect(response.webSocket).toBeNull();
    await expect(copies()).resolves.toStrictEqual([]);
  });

  it("does not start as the child of another", async () => {
    // A viewer first, so that the one world is awake before it is asked.
    const { socket } = await connect();

    const started = runInDurableObject(
      pikku(),
      async (agent: CreatureAgent) => {
        await agent.subAgent(CreatureAgent, "copy");
      }
    );

    await expect(started).rejects.toThrow("it has no children");
    socket.close();
    await expect(copies()).resolves.toStrictEqual([]);
  });

  it("takes away a copy that was started inside it before, as it wakes", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

    const kept = await runInDurableObject(
      pikku(),
      async (agent: CreatureAgent, state) => {
        state.storage.sql.exec(
          "INSERT INTO cf_agents_sub_agents (class, name, created_at) VALUES ('CreatureAgent', 'copy', 0)"
        );
        const before = agent.listSubAgents().map((copy) => copy.name);
        await agent.onStart();

        return { after: agent.listSubAgents(), before };
      }
    );

    const lines = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();

    expect(kept).toStrictEqual({ after: [], before: ["copy"] });
    expect(lines).toStrictEqual([
      expect.stringContaining("1 copies of the world had been started"),
    ]);
  });
});

const read = async (path: string, method = "GET") => {
  const response = await exports.default.fetch(
    new Request(`${ORIGIN}${path}`, { method })
  );

  // SAFETY: every page the Worker answers with is a JSON object.
  const body = response.ok ? ((await response.json()) as JsonObject) : null;

  return { body, status: response.status };
};

/** Asks from an address, as Cloudflare would say a request had come from it. */
const askFrom = async (
  address: string,
  path: string,
  method = "GET"
): Promise<number> => {
  const response = await exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      headers: { "CF-Connecting-IP": address },
      method,
    })
  );

  return response.status;
};

/** Asks from one address again and again, until an answer is not the one expected. */
const askUntilNot = async (
  expected: number,
  address: string,
  path: string,
  method = "GET"
): Promise<{ answered: number; last: number }> => {
  // More than twice the count, in case the minute turns over part way.
  for (let answered = 0; answered < 70; answered += 1) {
    // oxlint-disable-next-line no-await-in-loop -- they are counted in turn
    const status = await askFrom(address, path, method);

    if (status !== expected) {
      return { answered, last: status };
    }
  }

  return { answered: 70, last: expected };
};

describe("asking too often from one address", () => {
  it("turns away what could change something after a few tries, and nobody else", async () => {
    // Nothing opens the admin page without its secret, so each is refused.
    const tried = await askUntilNot(401, "203.0.113.7", "/api/admin");
    const neighbour = await askFrom("203.0.113.8", "/api/admin");
    const reading = await askFrom("203.0.113.7", "/api/diary");

    expect(tried.last).toBe(429);
    expect(tried.answered).toBeGreaterThanOrEqual(30);
    expect(neighbour).toBe(401);
    expect(reading).toBe(200);
  });

  it("lets far more through of what only reads", async () => {
    const asked = await askUntilNot(200, "203.0.113.9", "/api/memories");

    expect(asked).toStrictEqual({ answered: 70, last: 200 });
  });

  it("counts what changes nothing with what only reads, whatever its method", async () => {
    const heads = await askUntilNot(404, "203.0.113.11", "/api/diary", "HEAD");
    const strays = await askUntilNot(404, "203.0.113.12", "/api/brain", "POST");

    expect(heads).toStrictEqual({ answered: 70, last: 404 });
    expect(strays).toStrictEqual({ answered: 70, last: 404 });
  });

  it("says when to ask again", async () => {
    await askUntilNot(401, "203.0.113.10", "/api/admin");

    const response = await exports.default.fetch(
      new Request(`${ORIGIN}/api/admin`, {
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      })
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});

describe("everything the Worker answers", () => {
  it("tells a browser to take it for what it is, and to frame and run nothing", async () => {
    const answers = await Promise.all(
      ["/api/diary", "/api/nothing-here", "/agents/elsewhere"].map((path) =>
        exports.default.fetch(new Request(`${ORIGIN}${path}`))
      )
    );

    const sent = (name: string): (string | null)[] =>
      answers.map((answer) => answer.headers.get(name));

    expect(answers.map((answer) => answer.status)).toStrictEqual([
      200, 404, 404,
    ]);
    expect(sent("X-Content-Type-Options")).toStrictEqual(
      Array.from(answers, () => "nosniff")
    );
    expect(sent("X-Frame-Options")).toStrictEqual(
      Array.from(answers, () => "DENY")
    );
    expect(sent("Content-Security-Policy")).toStrictEqual(
      Array.from(answers, () => "default-src 'none'; frame-ancestors 'none'")
    );
  });
});

describe("the pages beside the map", () => {
  it("are given today's diary, or another day's", async () => {
    const today = await read("/api/diary");
    const first = await read("/api/diary?day=1");

    expect(today.body).toMatchObject({ day: today.body?.today });
    expect(Array.isArray(today.body?.entries)).toBeTruthy();
    expect(first.body).toMatchObject({ day: 1 });
  });

  it("are given who Bigfish is and what Bigfish remembers", async () => {
    const brain = await read("/api/brain");
    const memories = await read("/api/memories");

    expect(String(brain.body?.persona)).toContain(
      "You are Bigfish, a big fat fish."
    );
    expect(brain.body).toMatchObject({ skills: [], traits: [] });
    expect(memories.body).toMatchObject({
      memories: [],
      slots: { long: 32, short: 16 },
    });
  });

  it("are given no day for one that is not a day, and not today's", async () => {
    const answers = await Promise.all(
      ["abc", "0", "1.5", "-3", "", "1e2", " 2"].map((day) =>
        read(`/api/diary?day=${encodeURIComponent(day)}`)
      )
    );

    expect(answers.map((answer) => answer.status)).toStrictEqual([
      404, 404, 404, 404, 404, 404, 404,
    ]);
  });

  it("are given nothing else, and can change nothing", async () => {
    const statuses = await Promise.all([
      read("/api/diary?day=9999"),
      read("/api/secrets"),
      read("/api/memories", "POST"),
      read("/api/memories", "DELETE"),
    ]);

    expect(statuses.map((answer) => answer.status)).toStrictEqual([
      404, 404, 404, 404,
    ]);
  });
});

describe("a viewer", () => {
  it("is sent the world and the time as it connects", async () => {
    const { frames, socket } = await connect();
    const state = await frameOfType(frames, "cf_agent_state");
    const clock = await frameOfType(frames, "pikku:clock");
    socket.close();

    expect(state.state?.creature.activity.placeId).toBe("hollow");
    expect(state.state?.clockScale).toBe(1);
    expect(clock.now).toBeGreaterThan(0);
  });

  it("cannot change anything", async () => {
    const { frames, socket } = await connect();
    const before = await frameOfType(frames, "cf_agent_state");

    socket.send(
      JSON.stringify({
        state: { ...before.state, thought: "A viewer wrote this." },
        type: "cf_agent_state",
      })
    );
    await frameOfType(frames, "cf_agent_state_error");
    socket.close();

    const thought = await runInDurableObject(
      pikku(),
      (agent: CreatureAgent) => agent.state?.thought
    );

    expect(thought).toBeNull();
  });
});

describe("a world stored before a need was renamed", () => {
  /** The change to the store that renamed it. */
  const RENAMED = 14;

  it("has what was the need for company as its social need", async () => {
    const needs = await runInDurableObject(
      env.CreatureAgent.getByName("renamed"),
      (_agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        migrate(sql, RENAMED - 1);
        saveWorld(sql, createWorld(1, Date.now()));
        sql.exec(
          `UPDATE world SET state = json_remove(
             json_set(state, '$.creature.needs.company', 0.37),
             '$.creature.needs.social'
           )`
        );
        migrate(sql);

        return loadWorld(sql)?.creature.needs;
      }
    );

    expect(needs).toMatchObject({ social: 0.37 });
    expect(needs).not.toHaveProperty("company");
  });
});

describe("a world stored before the letterbox went up", () => {
  /** The change to the store that put it up. */
  const LETTERBOX = 19;

  it("has what was waiting about the island in the letterbox", async () => {
    const gifts = await runInDurableObject(
      env.CreatureAgent.getByName("posted"),
      (_agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        migrate(sql, LETTERBOX - 1);

        for (const [id, status, outcome, found] of [
          ["waiting", "waiting", null, null],
          ["tried", "waiting", null, 5],
          ["kept", "judged", "kept", 5],
        ] as const) {
          sql.exec(
            `INSERT INTO gifts (
               id, visitor, name, kind, note, place, left_at, real_at, status,
               outcome, found_at
             ) VALUES (?, 'v', 'Sam', 'note', 'Hello.', 'cove', 1, 1, ?, ?, ?)`,
            id,
            status,
            outcome,
            found
          );
        }

        migrate(sql);

        return sql
          .exec("SELECT id, place, found_at FROM gifts ORDER BY id")
          .toArray();
      }
    );

    expect(gifts).toStrictEqual([
      // What Bigfish had kept stays where it was found.
      { found_at: 5, id: "kept", place: "cove" },
      { found_at: null, id: "tried", place: "hollow" },
      { found_at: null, id: "waiting", place: "hollow" },
    ]);
  });
});

describe("a world stored before the Milk Bar became the Cafe", () => {
  /** The change to the store that renamed it. */
  const RENAMED = 16;

  it("has Bigfish, a thought and a memory at the Cafe", async () => {
    const stored = await runInDurableObject(
      env.CreatureAgent.getByName("cafe"),
      (_agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        migrate(sql, RENAMED - 1);
        saveWorld(sql, createWorld(1, Date.now()));
        sql.exec(
          `UPDATE world SET state = replace(state, 'hollow', 'milk-bar')`
        );
        sql.exec(
          `INSERT INTO thoughts (heartbeat, day, at, place, text, mood, energy)
           VALUES (1, 1, 0, 'milk-bar', 'A thought.', 0.5, 0.5)`
        );
        sql.exec(
          `INSERT INTO memory (id, state)
           VALUES (1, '{"note":"The radio at the Milk Bar played a song."}')`
        );
        migrate(sql);

        return {
          at: loadWorld(sql)?.creature.activity.placeId,
          memory: sql.exec<{ state: string }>("SELECT state FROM memory").one()
            .state,
          thought: sql
            .exec<{ place: string }>("SELECT place FROM thoughts")
            .one().place,
        };
      }
    );

    expect(stored.at).toBe("cafe");
    expect(stored.thought).toBe("cafe");
    expect(stored.memory).toBe(
      '{"note":"The radio at the Cafe played a song."}'
    );
  });
});

describe("the loop", () => {
  it("gives Bigfish a turn when a heartbeat is due", async () => {
    const { frames, socket } = await connect();
    await frameOfType(frames, "cf_agent_state");

    // The start of the next day, when Bigfish is sure to be awake.
    const morning = nextDayAt(Date.now());

    const state = await runInDurableObject(
      pikku(),
      async (agent: CreatureAgent) => {
        await agent.beatAt(morning);

        return agent.state;
      }
    );

    socket.close();

    // The stand-in mind acts and says nothing.
    expect(state?.thought).toBeNull();
    expect(state?.creature.activity.kind).not.toBe("idle");
  });

  it("does nothing until the next heartbeat is due", async () => {
    const { frames, socket } = await connect();
    await frameOfType(frames, "cf_agent_state");

    const morning = nextDayAt(Date.now());

    const [first, second] = await runInDurableObject(
      pikku(),
      async (agent: CreatureAgent) => {
        await agent.beatAt(morning);
        const afterFirst = agent.state;
        await agent.beatAt(morning + 1);

        return [afterFirst, agent.state];
      }
    );

    socket.close();

    expect(second).toStrictEqual(first);
  });

  it("starts the turn that is due at a tick, and nothing at the next", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("ticking"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const real = Date.now();
        // The island's clock is set to a morning, when Bigfish is sure to be up.
        migrate(sql);
        saveClock(sql, {
          realAt: real,
          scale: 1,
          worldAt: nextDayAt(real) + MINUTE,
        });
        await agent.onStart();
        agent.useMind(thoughtful);
        agent.tick();
        const begun = agent.readAdmin()?.loop;
        await agent.whenIdle();
        // Bigfish has only just set off, so no turn is due yet.
        agent.tick();

        return {
          after: agent.readAdmin()?.loop.busy,
          begun: begun?.busy,
          real,
          thought: agent.state?.thought,
          tickedAt: begun?.tickedAt,
          turns: agent.readAdmin()?.loop.turns,
        };
      }
    );

    expect(result).toMatchObject({
      after: [],
      begun: ["heartbeat"],
      thought: "Off for a snack.",
      turns: 1,
    });
    expect(result.tickedAt).toBeGreaterThanOrEqual(result.real);
  });

  it("keeps one tick on the schedule, at the pace of the clock as it is now", async () => {
    const ticks = await runInDurableObject(
      env.CreatureAgent.getByName("rescheduled"),
      async (agent: CreatureAgent) => {
        // A tick left over from a clock that ran faster than life.
        await agent.scheduleEvery(1, "tick");
        await agent.onStart();
        await agent.onStart();
        const schedules = await agent.listSchedules({ type: "interval" });

        return schedules.map((schedule) => ({
          callback: schedule.callback,
          every: schedule.type === "interval" ? schedule.intervalSeconds : null,
        }));
      }
    );

    expect(ticks).toStrictEqual([{ callback: "tick", every: 2 }]);
  });
});

describe("the turn log", () => {
  it("writes down each turn the mind is given", async () => {
    const morning = nextDayAt(Date.now());

    const logged = await runInDurableObject(
      pikku(),
      async (agent: CreatureAgent, state) => {
        await agent.beatAt(morning);

        return state.storage.sql
          .exec(
            "SELECT ok, action, dollars FROM turns ORDER BY id DESC LIMIT 1"
          )
          .one();
      }
    );

    expect(logged).toMatchObject({ dollars: 0, ok: 1 });
    expect(logged.action).toBeTypeOf("string");
  });
});

/** A mind that goes to the patch, and says why. */
const thoughtful: Mind = {
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    await act({
      action: { place: "patch", type: "go_to" },
      id: `thoughtful-${observation.heartbeat}`,
    });

    return { thought: "Off for a snack." };
  },
};

describe("the diary", () => {
  it("keeps what Bigfish thought, and where and how Bigfish was", async () => {
    // A world of its own, so that the thought is the first in its diary.
    const rows = await runInDurableObject(
      env.CreatureAgent.getByName("diarist"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(thoughtful);
        await agent.beatAt(nextDayAt(Date.now()));

        return state.storage.sql
          .exec(
            "SELECT heartbeat, day, place, text, action, accepted, mood FROM thoughts"
          )
          .toArray();
      }
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      accepted: 1,
      action: "go_to patch",
      day: 2,
      heartbeat: 1,
      place: "hollow",
      text: "Off for a snack.",
    });
    expect(rows[0]?.mood).toBeTypeOf("number");
  });

  it("reads a thought back once when the mind gives it again with its next try", async () => {
    // A mind that asks for the computer where there is none, and then
    // sits, with the same thought both times.
    const stuck: Mind = {
      moderate: trustWords,
      takeTurn: async (observation, act) => {
        await act({
          action:
            observation.heartbeat === 1
              ? { topic: "cairns", type: "browse" }
              : { minutes: 5, type: "wait" },
          id: `stuck-${observation.heartbeat}`,
        });

        return { thought: "Who piled that cairn?" };
      },
    };

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("stuck"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(stuck);
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + 2 * MINUTE);

        return {
          // The day after the one the world began on, as the turns were.
          read: thoughtsOn(state.storage.sql, 2).map(
            ({ accepted, action, heartbeat, text }) => ({
              accepted,
              action,
              heartbeat,
              text,
            })
          ),
          written: state.storage.sql
            .exec(
              "SELECT heartbeat, action, accepted FROM thoughts ORDER BY id"
            )
            .toArray(),
        };
      }
    );

    // Both turns are on record as they were, and read back as one thought.
    expect(result.written).toStrictEqual([
      { accepted: 0, action: 'browse "cairns"', heartbeat: 1 },
      { accepted: 1, action: "wait 5m", heartbeat: 2 },
    ]);
    expect(result.read).toStrictEqual([
      {
        accepted: 1,
        action: "wait 5m",
        heartbeat: 1,
        text: "Who piled that cairn?",
      },
    ]);
  });
});

/** A recent memory made on the world's first day, held this firmly. */
const remembered = (id: string, text: string, strength: number): Memory => ({
  id,
  madeOn: 1,
  recalls: 0,
  strength,
  text,
  tier: "short",
  touchedOn: 1,
});

/** What the memories page says of each of those, besides what differs. */
const LISTED = { madeOn: 1, recalls: 0, tier: "short" };

/** A question asked on the world's first day, and how far along it is. */
const wondered = (
  id: string,
  text: string,
  rest: Pick<Question, "lastOn" | "stage"> & Partial<Question>
): Question => ({
  against: 0,
  askedOn: 1,
  borne: 0,
  days: 1,
  deeds: 0,
  id,
  text,
  view: null,
  viewOn: null,
  ...rest,
});

const STARS = wondered("q1", "Where do the stars go?", {
  lastOn: 1,
  stage: "passing",
});

const SNUG = wondered("q2", "Why is the Hollow so snug?", {
  lastOn: 1,
  stage: "leaning",
  view: "The roots keep the wind out.",
  viewOn: 3,
});

const RAIN = wondered("q3", "Is rain louder at night?", {
  lastOn: 3,
  stage: "passing",
});

const CAIRN = wondered("q4", "Who piled that cairn?", {
  lastOn: 2,
  stage: "carried",
});

const FROGS = wondered("q5", "Do frogs sleep?", {
  lastOn: 4,
  stage: "carried",
});

const SNACK = wondered("q6", "Is a snack better first thing?", {
  lastOn: 4,
  stage: "settled",
  view: "It is.",
  viewOn: 4,
});

const TIDE = wondered("q7", "Why does the tide go out?", {
  lastOn: 2,
  stage: "settled",
  view: "The moon pulls it.",
  viewOn: 2,
});

describe("memory", () => {
  it("brings to mind what Bigfish remembers about where Bigfish is", async () => {
    const seen: string[][] = [];

    const watching: Mind = {
      moderate: trustWords,
      takeTurn: (observation) => {
        seen.push(observation.recalled);

        return Promise.resolve({ thought: null });
      },
    };

    const kept = await runInDurableObject(
      env.CreatureAgent.getByName("rememberer"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(watching);
        const { sql } = state.storage;

        const memory = {
          id: "m1",
          madeOn: 1,
          recalls: 0,
          strength: 0.5,
          text: "The Hollow is snug when it rains.",
          tier: "short",
          touchedOn: 1,
        };

        sql.exec(
          "INSERT INTO memory (id, state) VALUES (1, ?)",
          JSON.stringify({ made: 1, memories: [memory] })
        );
        await agent.beatAt(nextDayAt(Date.now()));

        // SAFETY: the agent saved this row itself, from its `MemoryState`,
        // and each memory in one has a count of its recalls.
        return JSON.parse(
          String(sql.exec("SELECT state FROM memory").one().state)
        ) as { memories: { recalls: number }[] };
      }
    );

    expect(seen).toStrictEqual([["The Hollow is snug when it rains."]]);
    expect(kept.memories[0]?.recalls).toBe(1);
  });

  it("is listed with what is held most firmly first", async () => {
    const page = await runInDurableObject(
      env.CreatureAgent.getByName("listed"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        saveMemory(state.storage.sql, {
          ...emptyMemory(),
          made: 3,
          memories: [
            remembered("m1", "The Cove is loud at high tide.", 0.3),
            remembered("m2", "The Hollow is snug when it rains.", 0.8),
            remembered("m3", "The frogs go quiet before rain.", 0.5),
          ],
        });

        return agent.readMemories();
      }
    );

    expect(page?.memories).toStrictEqual([
      {
        ...LISTED,
        id: "m2",
        strength: 0.8,
        text: "The Hollow is snug when it rains.",
      },
      {
        ...LISTED,
        id: "m3",
        strength: 0.5,
        text: "The frogs go quiet before rain.",
      },
      {
        ...LISTED,
        id: "m1",
        strength: 0.3,
        text: "The Cove is loud at high tide.",
      },
    ]);
    expect(page).toMatchObject({ slots: { long: 32, short: 16 }, today: 1 });
  });
});

/** A mind that notes which question each turn brings back, and waits. */
const pondering = (seen: Observation["wondering"][]): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation.wondering);
    await act({
      action: { minutes: 1, type: "wait" },
      id: `pondering-${observation.heartbeat}`,
    });

    return { thought: null };
  },
});

describe("what Bigfish wonders about", () => {
  it("comes back to mind where it is about, once in a day", async () => {
    const seen: Observation["wondering"][] = [];

    const told = await runInDurableObject(
      env.CreatureAgent.getByName("wonderer"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useMind(pondering(seen));
        saveQuestions(sql, {
          ...emptyQuestions(),
          made: 2,
          questions: [STARS, SNUG],
        });
        // Bigfish wakes at the Hollow, which one of the two is about.
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + 2 * MINUTE);

        return loadQuestions(sql).told;
      }
    );

    expect(seen).toStrictEqual([
      {
        text: "Why is the Hollow so snug?",
        view: "The roots keep the wind out.",
      },
      null,
    ]);
    expect(told).toStrictEqual({ day: 2, ids: ["q2"] });
  });

  it("is shown with what is furthest along first, and what has settled apart", async () => {
    const brain = await runInDurableObject(
      env.CreatureAgent.getByName("thinker"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        saveQuestions(sql, {
          ...emptyQuestions(),
          made: 7,
          questions: [STARS, SNUG, RAIN, CAIRN, FROGS, SNACK, TIDE],
        });
        saveMemory(sql, {
          ...emptyMemory(),
          made: 1,
          skills: [{ id: "s1", madeOn: 3, text: "Push the Cafe door low." }],
        });

        return agent.readBrain();
      }
    );

    // The one with a view, then those carried, then the passing ones, each
    // lot with the latest on Bigfish's mind first.
    expect(brain.wonders.map((wonder) => wonder.text)).toStrictEqual([
      SNUG.text,
      FROGS.text,
      CAIRN.text,
      RAIN.text,
      STARS.text,
    ]);
    expect(brain.wonders[0]).toStrictEqual({
      askedOn: 1,
      stage: "leaning",
      text: SNUG.text,
      view: "The roots keep the wind out.",
    });
    // The view held longest comes first.
    expect(brain.views).toStrictEqual([
      { about: TIDE.text, heldSince: 2, text: "The moon pulls it." },
      { about: SNACK.text, heldSince: 4, text: "It is." },
    ]);
    expect(brain.skills).toStrictEqual([
      { madeOn: 3, text: "Push the Cafe door low." },
    ]);
  });
});

/** Longer than it takes Bigfish to walk home to bed from anywhere. */
const WALK_HOME_MS = 5 * 60_000;

/**
 * From a morning to the last of its day's four sleeps, which is the one the
 * day is gone over in.
 */
const LAST_SLEEP_MS = DAY_MS - SLEEP_MS;

const SLEEP_SPEND = {
  dollars: 0.03,
  model: "sleep-model",
  usage: { cached: 0, input: 9000, output: 400, reasoning: 0 },
};

/** What a night's work might come up with. */
const dreamt: Slept = {
  proposal: {
    memories: [{ revises: null, text: "I went for a snack first thing." }],
    // The first is about what Bigfish thought that day. The second is not.
    musing: {
      asked: ["Is a snack better first thing?", "Where do the stars go?"],
      returned: [],
    },
    skills: [],
    // The day's diary has a snack in it, and no stars.
    subjects: ["Snack", "stars"],
    trait: "You have grown fond of early starts.",
  },
  spend: SLEEP_SPEND,
};

describe("a night's sleep", () => {
  it("goes over the day once Bigfish is in bed, and only once", async () => {
    const nights: Night[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("sleeper"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(thoughtful);
        agent.useSleeper(async (night) => {
          nights.push(night);
          await sleep(40);

          return dreamt;
        });
        const morning = nextDayAt(Date.now());
        const bedtime = morning + LAST_SLEEP_MS;
        await agent.beatAt(morning);
        const early = agent.startSleep(morning + WALK_HOME_MS);
        // The day's first sleep is only a sleep: the day is not over.
        const first = morning + AWAKE_MS;
        await agent.beatAt(first);
        await agent.beatAt(first + WALK_HOME_MS);
        const napping = agent.startSleep(first + WALK_HOME_MS + 1000);
        // Bigfish wakes half an hour on, and is off out again.
        await agent.beatAt(first + SLEEP_MS);
        // Bigfish walks home at bedtime, and is asleep by the heartbeat after.
        await agent.beatAt(bedtime);
        const walking = agent.startSleep(bedtime + 1000);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        const started = agent.startSleep(bedtime + WALK_HOME_MS + 1000);
        const again = agent.startSleep(bedtime + WALK_HOME_MS + 2000);
        // The next morning's turn has to wait for the night's work.
        const held = agent.startBeat(morning + DAY_MS);
        await agent.whenRested();
        const after = agent.startSleep(bedtime + WALK_HOME_MS + 3000);

        const row = state.storage.sql
          .exec("SELECT day, status, model, dollars, error FROM sleeps")
          .toArray();

        return { after, again, early, held, napping, row, started, walking };
      }
    );

    expect(result).toMatchObject({
      after: false,
      again: false,
      early: false,
      held: false,
      napping: false,
      started: true,
      walking: false,
    });
    expect(result.row).toStrictEqual([
      {
        day: 2,
        dollars: 0.03,
        error: null,
        model: "sleep-model",
        status: "done",
      },
    ]);
    expect(nights).toHaveLength(1);
    expect(nights[0]?.diary).toContain('"Off for a snack." Did: go_to patch.');
  });

  it("goes over the day as it ends, if Bigfish never got to bed", async () => {
    const nights: Night[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("up-late"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(thoughtful);
        agent.useSleeper((night) => {
          nights.push(night);

          return Promise.resolve(dreamt);
        });
        const morning = nextDayAt(Date.now());
        const bedtime = morning + LAST_SLEEP_MS;
        await agent.beatAt(morning);
        // No heartbeat puts Bigfish to bed: Bigfish is still out as the day ends.
        const early = agent.startSleep(bedtime + 10 * MINUTE);
        const atTheLast = agent.startSleep(bedtime + SLEEP_MS - 4 * MINUTE);
        await agent.whenRested();

        return { atTheLast, early, kind: agent.state?.creature.activity.kind };
      }
    );

    expect(result).toStrictEqual({
      atTheLast: true,
      early: false,
      kind: "walking",
    });
    expect(nights).toHaveLength(1);
  });

  it("keeps a question Bigfish asked, if the day's own thoughts were about it", async () => {
    const brain = await runInDurableObject(
      env.CreatureAgent.getByName("sleeper"),
      (agent: CreatureAgent) => agent.readBrain()
    );

    expect(brain.wonders).toStrictEqual([
      {
        askedOn: 2,
        stage: "passing",
        text: "Is a snack better first thing?",
        view: null,
      },
    ]);
    expect(brain.views).toStrictEqual([]);
  });

  it("is curious about what the day was about, and not what it was not", async () => {
    const brain = await runInDurableObject(
      env.CreatureAgent.getByName("sleeper"),
      (agent: CreatureAgent) => agent.readBrain()
    );

    expect(brain.curious).toStrictEqual([{ lasting: false, subject: "snack" }]);
  });

  it("keeps what the rules allow, with a copy of memory as it was", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("sleeper"),
      (_agent: CreatureAgent, state) => {
        const { sql } = state.storage;

        // SAFETY: the agent saved this row itself, from its `MemoryState`,
        // which holds a list of memories and a list of traits.
        const memory = JSON.parse(
          String(sql.exec("SELECT state FROM memory").one().state)
        ) as { memories: object[]; traits: object[] };

        return {
          before: sql.exec("SELECT state FROM memory_snapshots").toArray(),
          memory,
        };
      }
    );

    expect(result.memory.memories).toMatchObject([
      { id: "m1", text: "I went for a snack first thing.", tier: "short" },
    ]);
    expect(result.memory.traits).toMatchObject([
      { text: "You have grown fond of early starts." },
    ]);
    expect(result.before).toHaveLength(1);
    expect(JSON.parse(String(result.before[0]?.state))).toMatchObject({
      memories: [],
    });
  });

  it("leaves memory as it was when the night's work fails", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("restless"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(thoughtful);
        agent.useSleeper(() =>
          Promise.reject(new TurnError("It broke.", SLEEP_SPEND))
        );
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS;
        await agent.beatAt(bedtime - LAST_SLEEP_MS);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        agent.startSleep(bedtime + WALK_HOME_MS + 1000);
        await agent.whenRested();
        const { sql } = state.storage;

        return {
          memory: sql.exec("SELECT state FROM memory").toArray(),
          row: sql.exec("SELECT status, dollars, error FROM sleeps").toArray(),
        };
      }
    );

    expect(result.memory).toStrictEqual([]);
    // What it cost is still counted.
    expect(result.row).toStrictEqual([
      { dollars: 0.03, error: "It broke.", status: "failed" },
    ]);
  });

  it("tries a night that failed once more, after a pause, and no more", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("restless"),
      async (agent: CreatureAgent, state) => {
        let asked = 0;
        agent.useSleeper(() => {
          asked += 1;

          return Promise.reject(new TurnError("It broke again.", SLEEP_SPEND));
        });
        // The night before failed once already, in the test above.
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS + WALK_HOME_MS;
        const tooSoon = agent.startSleep(bedtime + 30_000);
        const later = agent.startSleep(bedtime + 90_000);
        await agent.whenRested();
        const third = agent.startSleep(bedtime + 240_000);
        const { sql } = state.storage;

        return {
          asked,
          later,
          row: sql
            .exec("SELECT status, attempts, dollars, error FROM sleeps")
            .toArray(),
          third,
          tooSoon,
        };
      }
    );

    expect(result).toMatchObject({
      asked: 1,
      later: true,
      third: false,
      tooSoon: false,
    });
    // Both tries failed, and both were paid for.
    expect(result.row).toStrictEqual([
      {
        attempts: 2,
        dollars: 0.06,
        error: "It broke again.",
        status: "failed",
      },
    ]);
  });

  it("is not gone over with nothing to do it with, nor while Bigfish is paused", async () => {
    const nights: Night[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("held-night"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useMind(thoughtful);
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS;
        await agent.beatAt(bedtime - LAST_SLEEP_MS);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        const inBed = bedtime + WALK_HOME_MS;
        // The tests have no key, so there is no model to go over the day.
        const unable = agent.startSleep(inBed + 1000);
        agent.useSleeper((night) => {
          nights.push(night);

          return Promise.resolve(dreamt);
        });
        // Going over a day costs money, and a paused Bigfish spends none.
        agent.pause();
        const paused = agent.startSleep(inBed + 2000);
        const waiting = sql.exec("SELECT day FROM sleeps").toArray();
        const asked = nights.length;
        await agent.resume(inBed + 3000);
        const resumed = agent.startSleep(inBed + 4000);
        await agent.whenRested();

        return {
          asked,
          done: sql.exec("SELECT day, status FROM sleeps").toArray(),
          paused,
          resumed,
          unable,
          waiting,
        };
      }
    );

    expect(result).toMatchObject({
      asked: 0,
      paused: false,
      resumed: true,
      unable: false,
      waiting: [],
    });
    expect(result.done).toStrictEqual([{ day: 2, status: "done" }]);
    expect(nights).toHaveLength(1);
  });

  it("goes over a day that was missed once Bigfish is up again, and none before it", async () => {
    const nights: Night[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("missed-night"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useMind(thoughtful);
        agent.useSleeper((night) => {
          nights.push(night);

          return Promise.resolve(dreamt);
        });
        // A thought on the first day, which nothing ever went over.
        sql.exec(
          `INSERT INTO thoughts (heartbeat, day, at, place, text, mood, energy)
           VALUES (0, 1, ?, 'hollow', 'Here I am.', 0.5, 0.5)`,
          Date.now()
        );
        const morning = nextDayAt(Date.now());
        const bedtime = morning + LAST_SLEEP_MS;
        await agent.beatAt(morning);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        // Bigfish is paused through the last sleep of the second day.
        agent.pause();
        const paused = agent.startSleep(bedtime + WALK_HOME_MS + 1000);
        const after = morning + DAY_MS;
        await agent.resume(after + MINUTE);
        const caught = agent.startSleep(after + 2 * MINUTE);
        await agent.whenRested();
        const again = agent.startSleep(after + 3 * MINUTE);

        return {
          again,
          caught,
          done: sql.exec("SELECT day, status FROM sleeps").toArray(),
          paused,
        };
      }
    );

    expect(result).toMatchObject({ again: false, caught: true, paused: false });
    expect(result.done).toStrictEqual([{ day: 2, status: "done" }]);
    // It was shown the second day, and what happened on it.
    expect(nights.map((night) => night.day)).toStrictEqual([2]);
    expect(nights[0]?.diary).toContain("Off for a snack.");
  });

  it("asks nothing of anyone after a day with no thoughts in it", async () => {
    const nights: Night[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("blank-day"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useMind(pondering([]));
        agent.useSleeper((night) => {
          nights.push(night);

          return Promise.resolve(dreamt);
        });
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS;
        await agent.beatAt(bedtime - LAST_SLEEP_MS);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        const started = agent.startSleep(bedtime + WALK_HOME_MS + 1000);
        await agent.whenRested();
        const again = agent.startSleep(bedtime + WALK_HOME_MS + 2000);

        return {
          again,
          memory: loadMemory(sql),
          row: sql
            .exec("SELECT day, status, ms, dollars, error FROM sleeps")
            .toArray(),
          started,
          turns: sql.exec("SELECT heartbeat FROM turns").toArray().length,
        };
      }
    );

    expect(result).toMatchObject({ again: false, started: true });
    expect(result.turns).toBeGreaterThan(0);
    // The day is marked as gone over, so that it is not come back to.
    expect(result.row).toStrictEqual([
      { day: 2, dollars: 0, error: null, ms: 0, status: "done" },
    ]);
    expect(nights).toStrictEqual([]);
    expect(result.memory).toStrictEqual(emptyMemory());
  });

  it("is copied as it was before a night that rewrote it", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("undone"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        const snug = remembered("m1", "The Hollow is snug when it rains.", 0.5);
        saveMemory(sql, { ...emptyMemory(), made: 1, memories: [snug] });
        agent.useMind(thoughtful);
        agent.useSleeper(() => Promise.resolve(dreamt));
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS;
        await agent.beatAt(bedtime - LAST_SLEEP_MS);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_HOME_MS);
        agent.startSleep(bedtime + WALK_HOME_MS + 1000);
        await agent.whenRested();
        const rewritten = loadMemory(sql);

        const kept = sql
          .exec<{ state: string }>("SELECT state FROM memory_snapshots")
          .toArray();

        return {
          // SAFETY: a copy is written by `snapshotMemory`, as memory is kept.
          copies: kept.map((copy) => JSON.parse(copy.state) as MemoryState),
          rewritten,
        };
      }
    );

    const [before, ...others] = result.copies;

    expect(
      result.rewritten.memories.map((memory) => memory.text)
    ).toStrictEqual([
      "The Hollow is snug when it rains.",
      "I went for a snack first thing.",
    ]);
    expect(result.rewritten.traits).toHaveLength(1);
    expect(others).toStrictEqual([]);
    expect(before?.memories.map((memory) => memory.text)).toStrictEqual([
      "The Hollow is snug when it rains.",
    ]);
    expect(before?.traits).toStrictEqual([]);
  });
});

/** A mind that sits with whatever animals live where Bigfish is. */
const neighbourly = (seen: Observation[]): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation);
    await act({
      action: { type: "watch" },
      id: `neighbourly-${observation.heartbeat}`,
    });

    return { thought: null };
  },
});

/** A little longer than Bigfish sits with the animals for. */
const WATCH_MS = WATCH_SECONDS * 1000 + 5000;

describe("sitting with the animals", () => {
  it("tells Bigfish what they were up to, and writes down only the visit", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("neighbour"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(neighbourly(seen));
        // Bigfish wakes in the Hollow, where the frogs live.
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + WATCH_MS);

        return {
          kept: state.storage.sql
            .exec("SELECT text FROM events WHERE kind = 'finished'")
            .toArray(),
          shown: JSON.stringify(agent.state),
        };
      }
    );

    const told = seen.at(-1)?.news.find((event) => event.kind === "finished");

    expect(told?.text).toBe("Bigfish 在洼地和frogs待在一起。");
    expect(told?.aside).toMatch(/^\S.+\.$/u);
    expect(result.kept).toStrictEqual([
      { text: "Bigfish 在洼地和frogs待在一起。" },
    ]);
    expect(result.shown).toContain("Bigfish 在洼地和frogs待在一起。");
    expect(result.shown).not.toContain(told?.aside);
  });
});

/** A mind that walks to the Cafe and looks something up there. */
const bookish = (seen: Observation[]): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation);
    await act({
      action:
        observation.place === "cafe"
          ? { topic: "why the tide goes out", type: "browse" }
          : { place: "cafe", type: "go_to" },
      id: `bookish-${observation.heartbeat}`,
    });

    return { thought: "I wonder." };
  },
});

/** What a look on the web might come back with. */
const found: Read = {
  reading: {
    site: "example.org",
    subjects: ["tide pools", "crabs"],
    summary: "Tide pools fill when the sea goes out.",
    title: "What lives in a tide pool",
    url: "https://www.example.org/tide-pools",
  },
  spend: {
    dollars: 0.015,
    model: "reader-model",
    usage: { cached: 0, input: 20_000, output: 200, reasoning: 0 },
  },
};

/** Longer than the walk from anywhere to the Cafe. */
const WALK_MS = 5 * 60_000;

/** A little longer than Bigfish sits at the old computer for. */
const BROWSE_MS = BROWSE_SECONDS * 1000 + 5000;

const READ_TEXT =
  "Bigfish read \u201CWhat lives in a tide pool\u201D on example.org: Tide pools fill when the sea goes out.";

describe("looking something up", () => {
  it("is done once for each time Bigfish sits down, and told as news", async () => {
    const seen: Observation[] = [];
    const topics: string[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("bookworm"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(bookish(seen));
        agent.useReader((topic) => {
          topics.push(topic);

          return Promise.resolve(found);
        });
        const there = nextDayAt(Date.now()) + WALK_MS;
        await agent.beatAt(there - WALK_MS);
        const early = agent.startRead();
        await agent.beatAt(there);
        const started = agent.startRead();
        const twice = agent.startRead();
        await agent.whenRead();
        const told = agent.tellReads(there + 10_000);
        const again = agent.tellReads(there + 11_000);
        await agent.beatAt(there + BROWSE_MS);
        const { sql } = state.storage;

        return {
          again,
          early,
          news: seen.at(-1)?.news.map((event) => event.text),
          events: sql
            .exec("SELECT kind, text, link FROM events WHERE kind = 'read'")
            .toArray(),
          reads: sql
            .exec("SELECT topic, status, site, dollars, told_at FROM reads")
            .toArray(),
          started,
          there,
          told,
          twice,
        };
      }
    );

    expect(result).toMatchObject({
      again: false,
      early: false,
      started: true,
      told: true,
      twice: false,
    });
    expect(topics).toStrictEqual(["why the tide goes out"]);
    expect(result.news).toContain(READ_TEXT);
    expect(result.reads).toStrictEqual([
      {
        dollars: 0.015,
        site: "example.org",
        status: "done",
        told_at: result.there + 10_000,
        topic: "why the tide goes out",
      },
    ]);
    expect(result.events).toStrictEqual([
      {
        kind: "read",
        link: "https://www.example.org/tide-pools",
        text: READ_TEXT,
      },
    ]);
  });

  it("reaches the mind at its next turn, with what Bigfish is now curious about", async () => {
    const seen: Observation[] = [];

    const last = await runInDurableObject(
      env.CreatureAgent.getByName("bookworm"),
      async (agent: CreatureAgent) => {
        agent.useMind(bookish(seen));
        // Long enough after the tests above for a turn to be due.
        await agent.beatAt(nextDayAt(Date.now()) + 2 * WALK_MS + BROWSE_MS);

        return seen.at(-1);
      }
    );

    expect(last?.curious).toStrictEqual(["tide pools", "crabs"]);
    expect(last?.computer?.readyInSeconds).toBeGreaterThan(0);
  });

  it("tells Bigfish when the old computer came up with nothing", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("unlucky"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(bookish(seen));
        // No reader is set: the tests have no key, so there is none.
        const there = nextDayAt(Date.now()) + WALK_MS;
        await agent.beatAt(there - WALK_MS);
        await agent.beatAt(there);
        const started = agent.startRead();
        const told = agent.tellReads(there + 10_000);
        await agent.beatAt(there + BROWSE_MS);
        const { sql } = state.storage;

        return {
          events: sql
            .exec("SELECT text, link FROM events WHERE kind = 'read'")
            .toArray(),
          reads: sql.exec("SELECT status, error, dollars FROM reads").toArray(),
          started,
          told,
        };
      }
    );

    expect(result).toMatchObject({ started: false, told: true });
    expect(result.reads).toStrictEqual([
      {
        dollars: 0,
        error: "There was nothing to look it up with.",
        status: "failed",
      },
    ]);
    expect(result.events).toStrictEqual([
      {
        link: null,
        text: "The old computer froze before Bigfish could read anything.",
      },
    ]);
    expect(seen.at(-1)?.news.map((event) => event.kind)).toContain("read");
  });

  it("counts what a look cost when it came to nothing", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("cut-off"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(bookish([]));
        agent.useReader(() =>
          Promise.reject(new TurnError("The page would not load.", found.spend))
        );
        const there = nextDayAt(Date.now()) + WALK_MS;
        await agent.beatAt(there - WALK_MS);
        await agent.beatAt(there);
        const started = agent.startRead();
        await agent.whenRead();
        const told = agent.tellReads(there + 10_000);
        const { sql } = state.storage;

        return {
          events: sql
            .exec("SELECT text FROM events WHERE kind = 'read'")
            .toArray(),
          reads: sql
            .exec("SELECT status, error, model, dollars, site FROM reads")
            .toArray(),
          started,
          told,
        };
      }
    );

    expect(result).toMatchObject({ started: true, told: true });
    expect(result.reads).toStrictEqual([
      {
        dollars: 0.015,
        error: "The page would not load.",
        model: "reader-model",
        site: null,
        status: "failed",
      },
    ]);
    expect(result.events).toStrictEqual([
      { text: "The old computer froze before Bigfish could read anything." },
    ]);
  });
});

/** A mind that only finds out what a turn cost during the turn after it. */
const payingLate = (): Mind => {
  let last: number | null = null;

  return {
    moderate: trustWords,
    takeTurn: (observation) => {
      const settled =
        last === null
          ? []
          : [
              {
                heartbeat: last,
                spend: {
                  dollars: 0.5,
                  model: "late-model",
                  usage: { cached: 900, input: 1000, output: 20, reasoning: 0 },
                },
              },
            ];

      last = observation.heartbeat;

      return Promise.resolve({ settled, thought: null });
    },
  };
};

describe("a cost that is known late", () => {
  it("is added to the turn it belongs to", async () => {
    // A world of its own, so its spending is not counted against the others.
    const rows = await runInDurableObject(
      env.CreatureAgent.getByName("late-payer"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(payingLate());
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + 5 * MINUTE);

        return state.storage.sql
          .exec(
            "SELECT heartbeat, model, input_tokens, cached_tokens, dollars FROM turns ORDER BY heartbeat"
          )
          .toArray();
      }
    );

    expect(rows).toStrictEqual([
      {
        cached_tokens: 900,
        dollars: 0.5,
        heartbeat: 1,
        input_tokens: 1000,
        model: "late-model",
      },
      {
        cached_tokens: 0,
        dollars: 0,
        heartbeat: 2,
        input_tokens: 0,
        model: null,
      },
    ]);
  });
});

describe("the record of actions", () => {
  it("keeps each action by the ID of the call that asked for it", async () => {
    const morning = nextDayAt(Date.now());

    const [action, turn] = await runInDurableObject(
      pikku(),
      async (agent: CreatureAgent, state) => {
        await agent.beatAt(morning);
        const { sql } = state.storage;

        return [
          sql
            .exec(
              "SELECT call_id, heartbeat, result FROM actions ORDER BY rowid DESC LIMIT 1"
            )
            .one(),
          sql
            .exec("SELECT heartbeat FROM turns ORDER BY heartbeat DESC LIMIT 1")
            .one(),
        ];
      }
    );

    expect(action?.call_id).toBe(`wanderer-${String(turn?.heartbeat)}`);
    expect(action?.heartbeat).toBe(turn?.heartbeat);
    expect(JSON.parse(String(action?.result))).toMatchObject({ ok: true });
  });
});

/** A mind that thinks for a while before it does anything. */
const slow = (ms: number): Mind => ({
  moderate: trustWords,
  takeTurn: async (_observation, act) => {
    await sleep(ms);
    await act({ action: { minutes: 5, type: "wait" }, id: "slow-1" });

    return { thought: "Took my time." };
  },
});

const pendingIn = (sql: SqlStorage): PendingTurn | null => {
  const { state } = sql
    .exec<{ state: string }>("SELECT state FROM loop WHERE id = 1")
    .one();

  // SAFETY: the agent saved this row itself, from its `LoopState`, whose
  // `pending` is the turn under way or null.
  const loop = JSON.parse(state) as { pending: PendingTurn | null };

  return loop.pending;
};

describe("a mind that takes its time", () => {
  it("does not keep the schedule waiting, and takes one turn at a time", async () => {
    // A world of its own, so the wait does not get in the other tests' way.
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("slow-thinker"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(slow(150));
        const morning = nextDayAt(Date.now());

        const started = agent.startBeat(morning);
        const again = agent.startBeat(morning);
        await sleep(30);
        const during = pendingIn(state.storage.sql);
        await agent.whenIdle();
        const after = pendingIn(state.storage.sql);

        return { after, again, during, started, thought: agent.state?.thought };
      }
    );

    expect(result).toMatchObject({ again: false, started: true });
    expect(result.during).toMatchObject({ action: null, heartbeat: 1 });
    expect(result.after).toBeNull();
    expect(result.thought).toBe("Took my time.");
  });
});

// This one comes last: it leaves Bigfish in bed until tomorrow, and every test
// in this file shares the one world.
describe("the daily budget", () => {
  it("sends Bigfish to bed once the day's money is spent", async () => {
    // Money's day ends at midnight UTC, which is four or five in the
    // afternoon on the island. Two hours before that Bigfish is always up and
    // the day's money still counts, whatever the time is where this is run.
    const afternoon = spendingDayStart(Date.now()) + REAL_DAY_MS - 120 * MINUTE;
    const out = createWorld(1, afternoon);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("spendthrift"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const { sql } = state.storage;
        saveWorld(sql, {
          ...out,
          creature: {
            ...out.creature,
            activity: { ...out.creature.activity, placeId: "jetty" },
          },
        });
        saveLoop(sql, createLoop(afternoon));
        // A turn that cost more than a whole day is allowed.
        sql.exec(
          `INSERT INTO turns (
             heartbeat, at, real_at, ms, ok, input_tokens, cached_tokens,
             output_tokens, reasoning_tokens, dollars
           ) VALUES (0, ?, ?, 0, 1, 0, 0, 0, 0, 1000)`,
          afternoon,
          Date.now()
        );
        const before = sql.exec("SELECT COUNT(*) AS turns FROM turns").one();
        // Long enough to walk home from the far end of the island.
        await agent.beatAt(afternoon);
        await agent.beatAt(afternoon + 40 * MINUTE);
        await agent.beatAt(afternoon + 50 * MINUTE);
        const after = sql.exec("SELECT COUNT(*) AS turns FROM turns").one();

        return { after, before, state: agent.state };
      }
    );

    expect(result.after.turns).toBe(result.before.turns);
    expect(result.state?.creature.activity.kind).toBe("sleeping");
    expect(result.state?.events.map((event) => event.text)).toContain(
      "Bigfish was worn out and turned in early."
    );
  });
});

/** A mind that is asked and never answers. */
const unanswering: Mind = {
  moderate: trustWords,
  // oxlint-disable-next-line promise/avoid-new -- it is the waiting that is wanted.
  takeTurn: () => new Promise(() => {}),
};

describe("a heartbeat cut short by a restart", () => {
  it("leaves nothing to clear up, and its turn is asked for again", async () => {
    const stub = env.CreatureAgent.getByName("restarted");
    const morning = nextDayAt(Date.now());

    // A crash waits for nothing, but an eviction waits for every timer, and
    // a turn's time limit is one. So this turn is given no limit.
    const limit = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(new AbortController().signal);

    const before = await runInDurableObject(
      stub,
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(unanswering);
        const started = agent.startBeat(morning);

        return {
          fibers: state.storage.sql
            .exec("SELECT name FROM cf_agents_runs")
            .toArray(),
          started,
        };
      }
    );

    await evictDurableObject(stub);
    limit.mockRestore();

    const after = await runInDurableObject(
      stub,
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useMind(thoughtful);
        const fibers = sql.exec("SELECT name FROM cf_agents_runs").toArray();
        const pending = pendingIn(sql);
        await agent.beatAt(morning + 1000);

        return {
          busy: agent.readAdmin()?.loop.busy,
          fibers,
          pending,
          thought: agent.state?.thought,
          turns: sql.exec("SELECT heartbeat, ok FROM turns").toArray(),
        };
      }
    );

    expect(before).toStrictEqual({
      fibers: [{ name: "heartbeat" }],
      started: true,
    });
    // The turn that was under way is still on record, and nothing is running.
    expect(after).toMatchObject({ busy: [], fibers: [] });
    expect(after.pending).toMatchObject({ attempts: 1, heartbeat: 1 });
    expect(after.turns).toStrictEqual([{ heartbeat: 1, ok: 1 }]);
    expect(after.thought).toBe("Off for a snack.");
  });
});

describe("a Durable Object asked before its world has begun", () => {
  it("has no page to show but who Bigfish is", async () => {
    const pages = await runInDurableObject(
      env.CreatureAgent.getByName("unbegun"),
      (agent: CreatureAgent, state) => {
        // The Worker starts the Durable Object before it asks it anything,
        // so a running Bigfish is never asked this early. Here the tables are
        // laid out and nothing more, and a call that is not async does not
        // start a Durable Object that has not started.
        migrate(state.storage.sql);

        return {
          admin: agent.readAdmin(),
          brain: agent.readBrain(),
          diary: agent.readDiary(null),
          gallery: agent.readGallery(),
          gifts: agent.readGifts(),
          memories: agent.readMemories(),
        };
      }
    );

    expect(pages).toMatchObject({
      admin: null,
      diary: null,
      gallery: null,
      gifts: null,
      memories: null,
    });
    expect(pages.brain.persona).toContain("You are Bigfish, a big fat fish.");
    expect(pages.brain).toMatchObject({ curious: [], views: [], wonders: [] });
  });
});

describe("a world stored without its loop", () => {
  it("is shown to nobody, and nothing can be made to happen in it", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("loopless"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        // A world and its loop are saved together, so a running Bigfish has
        // both or neither. This is the half that is guarded against.
        migrate(sql);
        saveWorld(sql, createWorld(1, Date.now()));
        await agent.onStart();
        const happened = await agent.placeEvent("A boat went by.");

        return {
          admin: agent.readAdmin(),
          events: sql.exec("SELECT text FROM events").toArray(),
          happened,
          shown: agent.state,
        };
      }
    );

    expect(result).toStrictEqual({
      admin: null,
      events: [],
      happened: { ok: false, why: "empty" },
      shown: null,
    });
  });
});
