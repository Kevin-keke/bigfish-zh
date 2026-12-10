import type { Usage } from "../../src/server/mind/cost.ts";
import { NO_USAGE, addUsage, cachedShare } from "../../src/server/mind/cost.ts";
import type {
  AnswerProbe,
  ModelProbe,
  RepeatProbe,
  ToolWaitProbe,
} from "./probes.ts";
import type { Rehearsal } from "./rehearsal.ts";
import { mean, median, percentile, sum } from "./stats.ts";

/** Turns the raw results of a run into the numbers and tables to decide by. */

/** The plan's gate: a turn should nearly always take less than this. */
export const GATE_P95_MS = 8000;

/** The plan cancels a turn that runs longer than this. */
export const SLOW_TURN_MS = 25_000;

export interface RehearsalSummary {
  model: string;
  kind: string;
  effort: string;
  turns: number;
  failed: number;
  /** Actions the world would not let Bigfish do. */
  refused: number;
  sessions: number;
  /** Milliseconds from sending a turn until it ended. */
  turnMs: { median: number; p95: number; max: number };
  /** Until the action was known and could be applied to the world. */
  actionMs: { median: number; p95: number };
  /** Until the turn was created: network and queueing, before any thinking. */
  createdMs: { median: number };
  /** Turns that ran past the plan's 25 seconds, or never finished. */
  slow: number;
  /** Mean tokens for a turn that worked. */
  tokens: Usage;
  /** The share of all input tokens that came from the cache, from 0 to 1. */
  cachedShare: number;
  /** Mean tool calls in a turn that worked. */
  callsPerTurn: number;
  dollars: number;
  dollarsPerTurn: number;
  dollarsPerDay: number;
  /** What the API says the sessions spent, in cents, if it said. */
  reportedCents: number | null;
  passesGate: boolean;
  stopped: string | null;
}

const present = <T>(values: readonly (T | null)[]): T[] =>
  values.filter((value) => value !== null);

export const summarise = (
  rehearsal: Rehearsal,
  turnsPerDay: number
): RehearsalSummary => {
  const { samples, sessions } = rehearsal;
  const worked = samples.filter((sample) => sample.ok);
  const turnTimes = present(worked.map((sample) => sample.endedMs));
  const actionTimes = present(worked.map((sample) => sample.actionMs));
  const createdTimes = present(worked.map((sample) => sample.createdMs));

  let total = NO_USAGE;

  for (const sample of samples) {
    total = addUsage(total, sample.usage ?? NO_USAGE);
  }

  const perTurn = (pick: (usage: Usage) => number): number =>
    Math.round(
      mean(present(worked.map((sample) => sample.usage)).map(pick)) || 0
    );

  const dollars = sum(samples.map((sample) => sample.dollars));
  const dollarsPerTurn = samples.length === 0 ? 0 : dollars / samples.length;
  const reported = present(sessions.map((session) => session.consumedCents));
  const p95 = percentile(turnTimes, 95);

  return {
    actionMs: {
      median: median(actionTimes),
      p95: percentile(actionTimes, 95),
    },
    cachedShare: cachedShare(total),
    callsPerTurn: mean(worked.map((sample) => sample.calls)) || 0,
    createdMs: { median: median(createdTimes) },
    dollars,
    dollarsPerDay: dollarsPerTurn * turnsPerDay,
    dollarsPerTurn,
    effort: rehearsal.effort,
    failed: samples.length - worked.length,
    model: rehearsal.model,
    passesGate: turnTimes.length > 0 && p95 < GATE_P95_MS,
    refused: samples.filter((sample) => sample.accepted === false).length,
    reportedCents: reported.length === 0 ? null : sum(reported),
    sessions: sessions.length,
    kind: rehearsal.kind,
    slow: samples.filter(
      (sample) => sample.endedMs === null || sample.endedMs > SLOW_TURN_MS
    ).length,
    stopped: rehearsal.stopped,
    tokens: {
      cached: perTurn((usage) => usage.cached),
      input: perTurn((usage) => usage.input),
      output: perTurn((usage) => usage.output),
      reasoning: perTurn((usage) => usage.reasoning),
    },
    turnMs: {
      max: turnTimes.length === 0 ? Number.NaN : Math.max(...turnTimes),
      median: median(turnTimes),
      p95,
    },
    turns: samples.length,
  };
};

export interface Results {
  startedAt: string;
  runtime: string;
  turnsPerDay: number;
  budget: number;
  spent: number;
  models: ModelProbe[];
  /** The cheapest accepted model with every default left on. */
  defaults: ModelProbe | null;
  rehearsals: Rehearsal[];
  webSearch: AnswerProbe | null;
  image: AnswerProbe | null;
  toolWait: ToolWaitProbe | { error: string } | null;
  repeatCreate: RepeatProbe | null;
}

const seconds = (ms: number): string =>
  Number.isNaN(ms) ? "-" : `${(ms / 1000).toFixed(1)}s`;

/** Dollars, with more decimal places the smaller the amount. */
const money = (dollars: number): string => {
  if (dollars >= 10) {
    return `$${dollars.toFixed(0)}`;
  }

  return dollars >= 0.1 || dollars === 0
    ? `$${dollars.toFixed(2)}`
    : `$${dollars.toFixed(4)}`;
};

const cents = (dollars: number): string => `${(dollars * 100).toFixed(2)}c`;

const percent = (share: number): string => `${Math.round(share * 100)}%`;

const count = (value: number | undefined): string =>
  value === undefined ? "-" : value.toLocaleString("en-US");

const yesNo = (value: boolean): string => (value ? "yes" : "no");

/** Lays rows out in columns, each as wide as its widest cell. */
export const table = (headers: string[], rows: string[][]): string => {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? "").length))
  );

  const line = (cells: string[]): string =>
    cells
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join("  ")
      .trimEnd();

  return [
    line(headers),
    line(widths.map((width) => "-".repeat(width))),
    ...rows.map(line),
  ].join("\n");
};

const modelsTable = (results: Results): string => {
  const probes = [...results.models];

  const rows = probes.map((probe) => [
    probe.model,
    yesNo(probe.accepted),
    seconds(probe.ms),
    count(probe.usage?.input),
    probe.accepted ? "" : (probe.error ?? ""),
  ]);

  if (results.defaults !== null) {
    const probe = results.defaults;
    rows.push([
      `${probe.model} (all defaults on)`,
      yesNo(probe.accepted),
      seconds(probe.ms),
      count(probe.usage?.input),
      probe.accepted ? "" : (probe.error ?? ""),
    ]);
  }

  return table(
    ["Model", "Accepted", "First turn", "Harness input tokens", "Note"],
    rows
  );
};

const timingTable = (summaries: RehearsalSummary[]): string =>
  table(
    [
      "Model",
      "Kind",
      "Turns",
      "Failed",
      "Turn median",
      "Turn p95",
      "Turn max",
      "Action median",
      "Action p95",
      "Over 25s",
      "Under 8s p95",
    ],
    summaries.map((summary) => [
      summary.model,
      summary.kind,
      String(summary.turns),
      String(summary.failed),
      seconds(summary.turnMs.median),
      seconds(summary.turnMs.p95),
      seconds(summary.turnMs.max),
      seconds(summary.actionMs.median),
      seconds(summary.actionMs.p95),
      String(summary.slow),
      yesNo(summary.passesGate),
    ])
  );

const costTable = (
  summaries: RehearsalSummary[],
  turnsPerDay: number
): string =>
  table(
    [
      "Model",
      "Kind",
      "Input/turn",
      "Cached/turn",
      "Output/turn",
      "Reasoning/turn",
      "Cached share",
      "Turns/session",
      "Cost/turn",
      `Cost/day at ${turnsPerDay.toLocaleString("en-US")} turns`,
    ],
    summaries.map((summary) => [
      summary.model,
      summary.kind,
      count(summary.tokens.input),
      count(summary.tokens.cached),
      count(summary.tokens.output),
      count(summary.tokens.reasoning),
      percent(summary.cachedShare),
      summary.sessions === 0
        ? "-"
        : (summary.turns / summary.sessions).toFixed(0),
      cents(summary.dollarsPerTurn),
      money(summary.dollarsPerDay),
    ])
  );

const answerLine = (label: string, probe: AnswerProbe | null): string => {
  if (probe === null) {
    return `${label}: not tested.`;
  }

  const detail = probe.worked
    ? `"${probe.text.trim()}"`
    : (probe.error ?? `answered "${probe.text.trim()}"`);

  return `${label}: ${yesNo(probe.worked)}, in ${seconds(probe.ms)}. ${detail}`;
};

const toolWaitLine = (probe: Results["toolWait"]): string => {
  if (probe === null) {
    return "A late tool result: not tested.";
  }

  if (!("accepted" in probe)) {
    return `A late tool result: could not be tested. ${probe.error}`;
  }

  const after = `after ${probe.waitedSeconds}s the session was "${probe.statusAfterWait ?? "unknown"}"`;

  return probe.accepted
    ? `A late tool result: accepted. ${after}, and it took the result and finished.`
    : `A late tool result: not accepted. ${after}. ${probe.error ?? ""}`;
};

const repeatLine = (probe: RepeatProbe | null): string => {
  const label = "Creating a session twice with one idempotency key";

  if (probe === null) {
    return `${label}: not tested.`;
  }

  if (probe.sameSession === null) {
    return `${label}: could not tell. ${probe.error ?? ""}`;
  }

  return probe.sameSession
    ? `${label}: gave one session, so the key is honoured.`
    : `${label}: gave two sessions, so the key is ignored and a retried request can leave a stray one running.`;
};

const spendLine = (results: Results): string => {
  const probe = results.models.find((model) => model.spend !== null);

  if (!probe?.spend) {
    return "spend_control: no session reported it.";
  }

  const { consumed, limit } = probe.spend;

  return `spend_control: accepted at creation as { limit } in cents. A session read back limit ${String(limit)} and consumed ${String(consumed)}.`;
};

const VOICE_LINES = 8;

const voiceOf = (rehearsal: Rehearsal): string => {
  const thoughts = rehearsal.samples
    .map((sample) => sample.thought)
    .filter((thought) => thought !== null);

  const said = rehearsal.samples
    .map((sample) => sample.action)
    .filter((action) => action?.startsWith("say ") === true);

  const step = Math.max(1, Math.floor(thoughts.length / VOICE_LINES));
  const picked = thoughts.filter((_, index) => index % step === 0);

  return [
    `${rehearsal.model}, ${rehearsal.kind}:`,
    ...picked.slice(0, VOICE_LINES).map((thought) => `  thought: ${thought}`),
    ...said.slice(0, VOICE_LINES).map((line) => `  ${line ?? ""}`),
  ].join("\n");
};

const stoppedLines = (summaries: RehearsalSummary[]): string[] =>
  summaries.flatMap((summary) =>
    summary.stopped === null
      ? []
      : [
          `${summary.model}, ${summary.kind} stopped after ${summary.turns} turns: ${summary.stopped}`,
        ]
  );

const reportedLine = (summaries: RehearsalSummary[]): string => {
  const reported = present(summaries.map((summary) => summary.reportedCents));
  const ours = sum(summaries.map((summary) => summary.dollars));

  return reported.length === 0
    ? "The API did not report what the sessions spent."
    : `The rehearsals cost ${money(ours)} by our sums, and ${money(sum(reported) / 100)} by the API's own count (which rounds each session down to a cent).`;
};

export const renderReport = (results: Results): string => {
  const summaries = results.rehearsals.map((rehearsal) =>
    summarise(rehearsal, results.turnsPerDay)
  );

  const sections = [
    `Agents API test, ${results.startedAt}, on ${results.runtime}`,
    `Spent about ${money(results.spent)} of a ${money(results.budget)} budget.`,
    "",
    "Which models the API accepts",
    modelsTable(results),
  ];

  if (summaries.length > 0) {
    sections.push(
      "",
      "How long a heartbeat takes",
      timingTable(summaries),
      "",
      "What a heartbeat costs",
      costTable(summaries, results.turnsPerDay),
      "",
      reportedLine(summaries),
      ...stoppedLines(summaries)
    );
  }

  sections.push(
    "",
    "Other questions",
    answerLine("Web search with no sandbox", results.webSearch),
    answerLine("A picture in a message", results.image),
    toolWaitLine(results.toolWait),
    repeatLine(results.repeatCreate),
    spendLine(results)
  );

  if (results.rehearsals.length > 0) {
    sections.push(
      "",
      "How Bigfish sounded",
      ...results.rehearsals.map(voiceOf)
    );
  }

  return sections.join("\n");
};
