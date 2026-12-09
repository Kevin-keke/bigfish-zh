import { describe, expect, it } from "bun:test";

import type { AgentSessionEvent } from "openai/resources/beta/agents/agents";

import type {
  ToolCall,
  ToolResult,
  TurnOutcome,
  TurnReader,
} from "../../src/server/mind/turn.ts";
import { followTurn, withUsage } from "../../src/server/mind/turn.ts";
import { event, toAsync } from "../fake-agents-api.ts";

const TURN = "turn_1";

const USAGE = {
  input_tokens: 1200,
  input_tokens_details: { cached_tokens: 1000 },
  output_tokens: 30,
  output_tokens_details: { reasoning_tokens: 12 },
  total_tokens: 1230,
};

const created = event({
  session: { id: "sess_1" },
  type: "agent.session.created",
});

const turnCreated = event({
  turn: { id: TURN, subagent_id: null },
  turn_id: TURN,
  type: "agent.session.turn.created",
});

const callAdded = event({
  item: {
    arguments: { place: "patch" },
    call_id: "call_1",
    name: "go_to",
    turn_id: TURN,
    type: "function_call",
  },
  type: "agent.session.turn.item.added",
});

const actionRequired = event({
  session: {
    id: "sess_1",
    required_actions: [
      {
        arguments: { place: "patch" },
        call_id: "call_1",
        name: "go_to",
        turn_id: TURN,
        type: "function_call",
      },
    ],
  },
  type: "agent.session.requires_action",
});

const message = (
  text: string,
  phase: "commentary" | "final_answer" | null
): AgentSessionEvent =>
  event({
    item: {
      content: [{ text, type: "output_text" }],
      phase,
      role: "assistant",
      turn_id: TURN,
      type: "message",
    },
    type: "agent.session.turn.item.done",
  });

const completed = event({
  turn: { error: null, id: TURN, usage: USAGE },
  turn_id: TURN,
  type: "agent.session.turn.completed",
  usage: USAGE,
});

const idle = event({ session: { id: "sess_1" }, type: "agent.session.idle" });

/** Follows the given events, noting every call and every reply. */
const follow = (events: AgentSessionEvent[], sessionId: string | null) => {
  const calls: ToolCall[] = [];
  const replies: ToolResult[] = [];
  let clock = 0;

  const outcome = followTurn({
    elapsed: () => {
      clock += 100;

      return clock;
    },
    events: toAsync(events),
    onCall: (call) => {
      calls.push(call);

      return call.name === "go_to"
        ? { ok: true, output: "正往绿荫地走去." }
        : { error: "You can't do that.", ok: false };
    },
    reply: async (_id, result) => {
      await Promise.resolve();
      replies.push(result);
    },
    sessionId,
  });

  return { calls, outcome, replies };
};

describe("following a turn", () => {
  it("answers the tool call and returns the closing answer", async () => {
    const { calls, outcome, replies } = follow(
      [
        created,
        turnCreated,
        callAdded,
        message('{"thought":"Breakfast."}', "final_answer"),
        completed,
        idle,
      ],
      null
    );

    const turn = await outcome;

    expect(turn).toMatchObject({
      calls: 1,
      error: null,
      sessionId: "sess_1",
      status: "completed",
      text: '{"thought":"Breakfast."}',
      turnId: TURN,
    });
    expect(turn.usage).toStrictEqual({
      cached: 1000,
      input: 1200,
      output: 30,
      reasoning: 12,
    });
    expect(calls).toStrictEqual([
      {
        args: { place: "patch" },
        callId: "call_1",
        name: "go_to",
        turnId: TURN,
      },
    ]);
    expect(replies).toStrictEqual([
      {
        call_id: "call_1",
        output: "正往绿荫地走去.",
        success: true,
        turn_id: TURN,
        type: "agent.session.input.tool_result",
      },
    ]);
  });

  it("answers a call once, however many times it is announced", async () => {
    const { outcome, replies } = follow(
      [turnCreated, callAdded, actionRequired, callAdded, completed, idle],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({ calls: 1 });
    expect(replies).toHaveLength(1);
  });

  it("sends a refusal back as a failed call with its reason", async () => {
    const refused = event({
      item: {
        arguments: {},
        call_id: "call_2",
        name: "fly",
        turn_id: TURN,
        type: "function_call",
      },
      type: "agent.session.turn.item.added",
    });

    const { outcome, replies } = follow(
      [turnCreated, refused, completed, idle],
      "sess_1"
    );

    await outcome;

    expect(replies).toStrictEqual([
      {
        call_id: "call_2",
        error: "You can't do that.",
        success: false,
        turn_id: TURN,
        type: "agent.session.input.tool_result",
      },
    ]);
  });

  it("notes when each thing happened", async () => {
    const { outcome } = follow(
      [turnCreated, callAdded, message("Done.", null), completed, idle],
      "sess_1"
    );

    const { marks } = await outcome;

    expect(marks).toStrictEqual({
      answer: 300,
      created: 100,
      ended: 400,
      firstCall: 200,
      idle: 500,
    });
  });

  it("does not take commentary for the answer", async () => {
    const { outcome } = follow(
      [
        turnCreated,
        message("Let me think.", "commentary"),
        message("Off we go.", "final_answer"),
        message("Still thinking.", "commentary"),
        completed,
        idle,
      ],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({
      commentary: "Still thinking.",
      text: "Off we go.",
    });
  });

  it("keeps the commentary of a turn that ends with no answer", async () => {
    const said = follow(
      [turnCreated, message("Off we go.", "commentary"), completed, idle],
      "sess_1"
    );

    const silent = follow([turnCreated, completed, idle], "sess_1");

    await expect(said.outcome).resolves.toMatchObject({
      commentary: "Off we go.",
      items: { message: 1 },
      status: "completed",
      text: "",
    });
    await expect(silent.outcome).resolves.toMatchObject({
      commentary: null,
      items: {},
      text: "",
    });
  });

  it("is not ended by the session being idle before the turn starts", async () => {
    const { outcome } = follow(
      [idle, turnCreated, message("Hello.", null), completed, idle],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({
      status: "completed",
      text: "Hello.",
    });
  });

  it("reports a turn that failed, and why", async () => {
    const failed = event({
      turn: {
        error: { code: "server_overloaded", message: "Try again later." },
        id: TURN,
        usage: null,
      },
      turn_id: TURN,
      type: "agent.session.turn.failed",
      usage: null,
    });

    const { outcome } = follow([turnCreated, failed, idle], "sess_1");

    await expect(outcome).resolves.toMatchObject({
      error: "server_overloaded: Try again later.",
      status: "failed",
      usage: null,
    });
  });

  it("ignores the end of a turn that is not the one it is following", async () => {
    const other = event({
      turn: { error: null, id: "turn_0", usage: USAGE },
      turn_id: "turn_0",
      type: "agent.session.turn.completed",
      usage: USAGE,
    });

    const { outcome } = follow(
      [turnCreated, other, idle, message("Mine.", null), completed, idle],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({ text: "Mine." });
  });

  it("stops when the session itself fails", async () => {
    const failed = event({
      session: { error: "Something broke.", id: "sess_1" },
      type: "agent.session.failed",
    });

    const { outcome } = follow([turnCreated, failed], "sess_1");

    await expect(outcome).resolves.toMatchObject({
      error: "Something broke.",
      status: "failed",
    });
  });

  it("throws if the stream ends before the turn does", async () => {
    const { outcome } = follow([turnCreated, callAdded], "sess_1");

    await expect(outcome).rejects.toThrow(
      "The event stream ended before the turn did."
    );
  });

  it("takes no notice of what another turn says", async () => {
    const other = event({
      item: {
        content: [{ text: "Not mine.", type: "output_text" }],
        phase: "final_answer",
        role: "assistant",
        turn_id: "turn_0",
        type: "message",
      },
      type: "agent.session.turn.item.done",
    });

    const { outcome } = follow(
      [turnCreated, message("Mine.", "final_answer"), other, completed, idle],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({
      items: { message: 1 },
      text: "Mine.",
    });
  });

  it("answers nothing that is added to the turn but a tool call", async () => {
    const searching = event({
      item: {
        id: "ws_1",
        status: "in_progress",
        turn_id: TURN,
        type: "web_search_call",
      },
      type: "agent.session.turn.item.added",
    });

    const { calls, outcome, replies } = follow(
      [turnCreated, searching, message("Found it.", null), completed, idle],
      "sess_1"
    );

    const turn = await outcome;

    expect(turn).toMatchObject({ calls: 0, text: "Found it." });
    expect(turn.marks.firstCall).toBeNull();
    expect(calls).toStrictEqual([]);
    expect(replies).toStrictEqual([]);
  });

  it("stops when the session reaches its spending limit", async () => {
    const spent = event({
      session: { id: "sess_1" },
      type: "agent.session.budget_reached",
    });

    const { outcome } = follow([turnCreated, spent], null);

    await expect(outcome).resolves.toMatchObject({
      error: "The session reached its spending limit.",
      sessionId: "sess_1",
      status: "failed",
    });
  });

  it("keeps how a turn ended when the limit is reached after it", async () => {
    const spent = event({
      session: { id: "sess_1" },
      type: "agent.session.budget_reached",
    });

    const { outcome } = follow(
      [turnCreated, message("Done.", null), completed, spent],
      "sess_1"
    );

    await expect(outcome).resolves.toMatchObject({
      error: "The session reached its spending limit.",
      status: "completed",
      text: "Done.",
    });
  });

  it("gives the reason a stream gave for a session that then failed", async () => {
    const coded = event({
      error: { code: "rate_limited", message: "Slow down.", type: "limit" },
      type: "error",
    });

    const failed = event({
      session: { error: "Something broke.", id: "sess_1" },
      type: "agent.session.failed",
    });

    const { outcome } = follow([turnCreated, coded, failed], "sess_1");

    await expect(outcome).resolves.toMatchObject({
      error: "rate_limited: Slow down.",
      status: "failed",
    });
  });

  it("names the kind of error when the stream gives no code for it", async () => {
    const uncoded = event({
      error: { code: null, message: "No such thing.", type: "invalid_request" },
      type: "error",
    });

    const failed = event({
      session: { error: null, id: "sess_1" },
      type: "agent.session.failed",
    });

    const { outcome } = follow([uncoded, failed], null);

    await expect(outcome).resolves.toMatchObject({
      error: "invalid_request: No such thing.",
      sessionId: "sess_1",
      turnId: null,
    });
  });

  it("throws if a turn ends before the session has been named", async () => {
    const { outcome } = follow([turnCreated, completed, idle], null);

    await expect(outcome).rejects.toThrow(
      "The stream ended a turn without naming its session."
    );
  });

  it("throws if a tool is called before the session has been named", async () => {
    const { calls, outcome } = follow([turnCreated, callAdded], null);

    await expect(outcome).rejects.toThrow(
      "A tool call arrived before the session was named."
    );
    expect(calls).toStrictEqual([]);
  });
});

/** A turn as it comes off the stream, which never carries the usage. */
const ENDED: TurnOutcome = {
  calls: 0,
  commentary: null,
  error: null,
  items: {},
  marks: { answer: 5, created: 1, ended: 6, firstCall: null, idle: 7 },
  sessionId: "sess_1",
  status: "completed",
  text: "Done.",
  turnId: TURN,
  usage: null,
};

/** Reads a turn back, giving its usage only from the given read onwards. */
const readerFrom = (read: number) => {
  let reads = 0;

  const turns: TurnReader = {
    retrieve: () => {
      reads += 1;

      return Promise.resolve({ usage: reads >= read ? USAGE : null });
    },
  };

  return { reads: () => reads, turns };
};

const QUICK = { everyMs: 1, forMs: 1000 };

describe("a turn's usage", () => {
  it("is read back once the API has added it", async () => {
    const { reads, turns } = readerFrom(3);
    const outcome = await withUsage(turns, ENDED, QUICK);

    expect(outcome.usage).toStrictEqual({
      cached: 1000,
      input: 1200,
      output: 30,
      reasoning: 12,
    });
    expect(reads()).toBe(3);
  });

  it("is not asked for when it is already known", async () => {
    const { reads, turns } = readerFrom(1);
    const known = { cached: 1, input: 2, output: 3, reasoning: 0 };
    const outcome = await withUsage(turns, { ...ENDED, usage: known }, QUICK);

    expect(outcome.usage).toBe(known);
    expect(reads()).toBe(0);
  });

  it("is left empty if it never turns up", async () => {
    const { turns } = readerFrom(Number.POSITIVE_INFINITY);
    const outcome = await withUsage(turns, ENDED, { everyMs: 1, forMs: 10 });

    expect(outcome.usage).toBeNull();
  });

  it("is left empty if the turn cannot be read", async () => {
    const turns: TurnReader = {
      retrieve: () => Promise.reject(new Error("Gone.")),
    };

    await expect(withUsage(turns, ENDED, QUICK)).resolves.toStrictEqual(ENDED);
  });
});
