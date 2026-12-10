import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import OpenAI from "openai";

import { PRICES } from "../src/server/mind/cost.ts";
import type { Effort } from "../src/server/mind/session-mind.ts";
import { EFFORTS } from "../src/server/mind/session-mind.ts";
import type { TurnKind } from "./spike/brief.ts";
import { TURN_KINDS } from "./spike/brief.ts";
import type { Budget } from "./spike/budget.ts";
import { createBudget } from "./spike/budget.ts";
import type { HeldCall, ProbeContext } from "./spike/probes.ts";
import {
  answerHeldCall,
  holdToolCall,
  probeDefaults,
  probeImage,
  probeModel,
  probeRepeatCreate,
  probeWebSearch,
} from "./spike/probes.ts";
import { rehearse } from "./spike/rehearsal.ts";
import type { Results } from "./spike/report.ts";
import { renderReport } from "./spike/report.ts";

/**
 * Milestone 0: a paid test of OpenAI's Agents API, to find out whether it is
 * quick and cheap enough to be Bigfish's mind before anything is built on it.
 *
 *   bun run spike                   says what would be run, and sends nothing
 *   bun run spike --budget 5        runs it, spending no more than five dollars
 *
 * The key is read from OPENAI_API_KEY, which `bun run spike` takes from
 * `.dev.vars` if it is there. See docs/reference/agents-api.mdx for the rest.
 */

const HELP = `Usage: bun run spike [options]

  --budget <dollars>     The most this run may spend. Without it nothing is sent.
  --models <a,b>         Models to rehearse on. Default: gpt-6-luna,gpt-6.1-terra
  --check-models <a,b>   Models to ask whether the API accepts them.
                         Default: gpt-6-luna,gpt-6.1-terra,gpt-6-sol,gpt-6.2-sol
  --kinds <a,b>          tool, structured or both. Default: tool,structured
  --turns <n>            Turns in each rehearsal. Default: 100
  --effort <level>       Reasoning effort: ${EFFORTS.join(", ")}. Default: low
  --rotate-at <tokens>   Start a new session once one model call reads more
                         input than this. Default: 20000
  --timeout <seconds>    Give up on a turn after this long. Default: 60
  --tool-wait <seconds>  How long to leave a tool call unanswered, at least.
                         Default: 120
  --turns-per-day <n>    Turns in a day, for the cost projection. Default: 5000
  --skip <a,b>           Parts to leave out: models, rehearsals, extras
  --keep                 Leave the sessions in place afterwards
  --out <file>           Where to save the full results as JSON.
                         Default: .spike/agents-api-<time>.json
  --help                 Show this`;

const { values: flags } = parseArgs({
  options: {
    budget: { type: "string" },
    "check-models": {
      default: "gpt-6-luna,gpt-6.1-terra,gpt-6-sol,gpt-6.2-sol",
      type: "string",
    },
    effort: { default: "low", type: "string" },
    help: { default: false, type: "boolean" },
    keep: { default: false, type: "boolean" },
    models: { default: "gpt-6-luna,gpt-6.1-terra", type: "string" },
    out: { type: "string" },
    "rotate-at": { default: "20000", type: "string" },
    kinds: { default: "tool,structured", type: "string" },
    skip: { default: "", type: "string" },
    timeout: { default: "60", type: "string" },
    "tool-wait": { default: "120", type: "string" },
    turns: { default: "100", type: "string" },
    "turns-per-day": { default: "5000", type: "string" },
  },
});

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const list = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

const positive = (name: string, value: string): number => {
  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : fail(`--${name} must be a number above zero, not "${value}".`);
};

const TURN_KIND_NAMES = new Set<string>(TURN_KINDS);
const EFFORT_NAMES = new Set<string>(EFFORTS);

const isTurnKind = (value: string): value is TurnKind =>
  TURN_KIND_NAMES.has(value);

const isEffort = (value: string): value is Effort => EFFORT_NAMES.has(value);

const SECOND = 1000;
const PARTS = new Set(["models", "rehearsals", "extras"]);

const readOptions = () => {
  const kinds = list(flags.kinds).map((kind) =>
    isTurnKind(kind) ? kind : fail(`"${kind}" is not a kind of turn.`)
  );

  const effort = isEffort(flags.effort)
    ? flags.effort
    : fail(`"${flags.effort}" is not a reasoning effort.`);

  const skip = list(flags.skip).map((part) =>
    PARTS.has(part) ? part : fail(`"${part}" is not a part of the run.`)
  );

  const models = list(flags.models);
  const checkModels = list(flags["check-models"]);

  for (const model of [...models, ...checkModels]) {
    if (!PRICES.has(model)) {
      fail(
        `No price is known for "${model}". Add it to src/server/mind/cost.ts.`
      );
    }
  }

  return {
    checkModels,
    effort,
    keepSessions: flags.keep,
    models,
    rotateAtTokens: positive("rotate-at", flags["rotate-at"]),
    kinds,
    skip,
    timeoutMs: positive("timeout", flags.timeout) * SECOND,
    toolWaitMs: positive("tool-wait", flags["tool-wait"]) * SECOND,
    turns: positive("turns", flags.turns),
    turnsPerDay: positive("turns-per-day", flags["turns-per-day"]),
  };
};

type Options = ReturnType<typeof readOptions>;

const describePlan = (options: Options): string => {
  const { checkModels, models, kinds, skip, turns } = options;
  const lines = ["This run would:"];

  if (!skip.includes("models")) {
    lines.push(
      `- ask whether the API accepts ${checkModels.join(", ")}, with one tiny turn each`
    );
  }

  if (!skip.includes("rehearsals")) {
    lines.push(
      `- rehearse ${turns} heartbeats on each of ${models.join(", ")}, in each kind of turn (${kinds.join(", ")}), at "${options.effort}" reasoning effort`
    );
  }

  if (!skip.includes("extras")) {
    lines.push(
      "- try web search and a picture with no sandbox, with one turn each",
      "- create a session twice with one idempotency key, to see whether that makes one or two",
      `- leave one tool call unanswered for at least ${options.toolWaitMs / SECOND} seconds, then answer it`
    );
  }

  return lines.join("\n");
};

const log = (line: string): void => {
  console.log(line);
};

/** The accepted model that costs least, for the questions any model answers. */
const cheapest = (models: string[]): string | null =>
  models.toSorted(
    (a, b) => (PRICES.get(a)?.input ?? 0) - (PRICES.get(b)?.input ?? 0)
  )[0] ?? null;

const runRehearsals = async (
  client: OpenAI,
  options: Options,
  budget: Budget,
  models: string[]
): Promise<Results["rehearsals"]> => {
  const rehearsals: Results["rehearsals"] = [];

  const runs = models.flatMap((model) =>
    options.kinds.map((kind) => ({ model, kind }))
  );

  for (const [index, { model, kind }] of runs.entries()) {
    const price = PRICES.get(model);

    if (!price || budget.isSpent()) {
      continue;
    }

    // Each rehearsal gets an even share of what is left, so that a dear one
    // cannot leave nothing for those after it.
    const share = createBudget(budget.left() / (runs.length - index));
    log(
      `\nRehearsing ${options.turns} turns on ${model}, of the ${kind} kind, with up to $${share.limit.toFixed(2)}:`
    );

    // oxlint-disable-next-line no-await-in-loop -- one at a time, to time each fairly.
    const rehearsal = await rehearse({
      budget: share,
      client,
      effort: options.effort,
      keepSessions: options.keepSessions,
      log,
      model,
      price,
      rotateAtTokens: options.rotateAtTokens,
      kind,
      timeoutMs: options.timeoutMs,
      turns: options.turns,
    });

    budget.spend(share.spent());
    rehearsals.push(rehearsal);
  }

  return rehearsals;
};

const save = async (results: Results, file: string): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(results, null, 2)}\n`);
};

const run = async (
  apiKey: string,
  options: Options,
  budget: Budget
): Promise<Results> => {
  // No retries: a request that fails should show up in the numbers.
  const client = new OpenAI({ apiKey, maxRetries: 0 });

  const context: ProbeContext = {
    budget,
    client,
    keepSessions: options.keepSessions,
    log,
    timeoutMs: options.timeoutMs,
  };

  const results: Results = {
    budget: budget.limit,
    defaults: null,
    image: null,
    models: [],
    rehearsals: [],
    repeatCreate: null,
    runtime: `Node ${process.version}`,
    spent: 0,
    startedAt: new Date().toISOString(),
    toolWait: null,
    turnsPerDay: options.turnsPerDay,
    webSearch: null,
  };

  let accepted = [...new Set([...options.checkModels, ...options.models])];

  if (!options.skip.includes("models")) {
    log("Asking which models the API accepts:");

    for (const model of options.checkModels) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time, to time each fairly.
      const probe = await probeModel(context, model);
      results.models.push(probe);
      log(
        `  ${model}: ${probe.accepted ? "accepted" : `not accepted (${probe.error ?? "no reason given"})`}`
      );
    }

    const refused = new Set(
      results.models
        .filter((probe) => !probe.accepted)
        .map((probe) => probe.model)
    );

    accepted = accepted.filter((model) => !refused.has(model));
  }

  const extras = options.skip.includes("extras") ? null : cheapest(accepted);
  let held: HeldCall | { error: string } | null = null;

  if (extras !== null) {
    log(`\nLeaving a tool call unanswered on ${extras}.`);
    held = await holdToolCall(context, extras);
  }

  if (!options.skip.includes("rehearsals")) {
    results.rehearsals = await runRehearsals(
      client,
      options,
      budget,
      options.models.filter((model) => accepted.includes(model))
    );
  }

  if (extras !== null) {
    log(`\nTrying the other questions on ${extras}.`);
    results.defaults = await probeDefaults(context, extras);
    results.webSearch = await probeWebSearch(context, extras);
    results.image = await probeImage(context, extras);
    results.repeatCreate = await probeRepeatCreate(context, extras);
  }

  if (held !== null && "call" in held) {
    const remaining = options.toolWaitMs - (Date.now() - held.heldAt);

    if (remaining > 0) {
      log(`\nWaiting ${Math.ceil(remaining / SECOND)}s before answering.`);
      await sleep(remaining);
    }

    results.toolWait = await answerHeldCall(context, held);
  } else {
    results.toolWait = held;
  }

  results.spent = budget.spent();

  return results;
};

const main = async (): Promise<void> => {
  if (flags.help) {
    log(HELP);

    return;
  }

  const options = readOptions();
  log(describePlan(options));

  if (flags.budget === undefined) {
    log(
      "\nNothing was sent. Add --budget <dollars> to run it, for example --budget 5."
    );

    return;
  }

  const budget = createBudget(positive("budget", flags.budget));
  const apiKey = process.env.OPENAI_API_KEY ?? "";

  if (apiKey === "") {
    fail(
      "\nOPENAI_API_KEY is not set. Put it in .dev.vars as OPENAI_API_KEY=... and run this again."
    );
  }

  log(`\nIt will stop once it has spent $${budget.limit.toFixed(2)}.\n`);

  const results = await run(apiKey, options, budget);
  const stamp = results.startedAt.replaceAll(/[:.]/gu, "-");
  const file = flags.out ?? path.join(".spike", `agents-api-${stamp}.json`);
  await save(results, file);

  log(`\n${renderReport(results)}`);
  log(`\nThe full results are in ${file}.`);
};

await main();
