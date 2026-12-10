import type { Action, ActionResult } from "../world/actions.ts";
import { act, labelAction, putToBed, turnBack } from "../world/actions.ts";
import type { Activity } from "../world/activities.ts";
import { MINUTE, SECOND, isSleepTime } from "../world/clock.ts";
import { energyOf } from "../world/feelings.ts";
import type { World, WorldEvent } from "../world/world.ts";
import { advanceWorld } from "../world/world.ts";
import type { ActionCall, Mind, Settled, Spend, Turn } from "./mind/mind.ts";
import { TurnError } from "./mind/mind.ts";
import { isFitToShow } from "./mind/moderation.ts";
import type { Observation, Remembered } from "./mind/observation.ts";
import { observe } from "./mind/observation.ts";

/**
 * One heartbeat: bring the world up to date, then either let it be, send
 * Bigfish to bed, or give the mind a turn. It takes the current state and
 * returns the next one, and leaves saving to the caller.
 */

/** What the loop remembers between heartbeats. */
export interface LoopState {
  /** How many turns the mind has been given. */
  turns: number;
  /** The earliest moment the next heartbeat should do anything. */
  nextBeatAt: number;
  /** Things that have happened since the mind last looked, oldest first. */
  inbox: WorldEvent[];
  /**
   * What Bigfish thought on the latest turn, if it was a turn with a thought
   * fit to show. It is shown for as long as Bigfish goes on doing what it came
   * with, so it goes when a new turn begins or the world moves Bigfish on.
   */
  thought: string | null;
  /** How many turns in a row have gone wrong. */
  failures: number;
  /** How much recent input came from the prompt cache. */
  cache: CacheTally;
  /**
   * The turn the mind is part-way through. It is saved before the mind is
   * asked, so that after a restart the same turn is picked up again and
   * another is not started on top of it.
   */
  pending: PendingTurn | null;
}

/** A turn that has begun and not yet ended. */
export interface PendingTurn {
  heartbeat: number;
  /** How many times this turn has been started, counting restarts. */
  attempts: number;
  /** What Bigfish has tried to do this turn, in a few words, if anything yet. */
  action: string | null;
  /** Whether the world let Bigfish do it. */
  accepted: boolean | null;
}

/**
 * Input tokens over the last few turns and how many of them were cached,
 * with each turn counting for a little less than the one after it.
 */
export interface CacheTally {
  input: number;
  cached: number;
}

export const createLoop = (at: number): LoopState => ({
  cache: { cached: 0, input: 0 },
  failures: 0,
  inbox: [],
  nextBeatAt: at,
  pending: null,
  thought: null,
  turns: 0,
});

/** How a turn went, for the log. */
export interface TurnRecord {
  heartbeat: number;
  at: number;
  ok: boolean;
  /** What went wrong, if the turn failed. */
  error: string | null;
  /** What Bigfish tried to do, in a few words. */
  action: string | null;
  /** Whether the world let Bigfish do it. */
  accepted: boolean | null;
  /** What Bigfish thought, if it was a thought fit to show. */
  thought: string | null;
  spend: Spend | null;
}

export interface Beat {
  world: World;
  loop: LoopState;
  /** Everything that happened during this heartbeat, oldest first. */
  events: WorldEvent[];
  /** The turn the mind was given, if this heartbeat gave it one. */
  turn: TurnRecord | null;
}

/** An action that has been carried out, kept so that it is never done twice. */
export interface Done {
  callId: string;
  heartbeat: number;
  at: number;
  action: Action;
  result: ActionResult;
}

/** A point in a heartbeat at which everything so far is saved together. */
export interface Step {
  world: World;
  loop: LoopState;
  /** What has happened since the step before, oldest first. */
  events: WorldEvent[];
  /** The action just carried out, on the step that follows one. */
  done: Done | null;
  /** How the turn went, on the step that ends one. */
  turn: TurnRecord | null;
  /** What earlier turns turned out to cost, to be added to their records. */
  settled: readonly Settled[];
}

/**
 * Where a heartbeat saves its progress. A turn on a model takes seconds and
 * the server can restart at any point in it, so each step is saved as it
 * happens instead of all of them at the end.
 */
export interface Progress {
  /** The result of an action that was carried out before, by its call ID. */
  resultOf: (callId: string) => ActionResult | null;
  /** Saves a step. Either all of it is kept or none of it is. */
  save: (step: Step) => void;
}

/** Keeps nothing, for when only the outcome of a heartbeat matters. */
const NO_PROGRESS: Progress = {
  resultOf: () => null,
  save: () => {
    // Nothing is kept.
  },
};

export interface BeatOptions {
  /** Where to save each step. Without it, nothing is saved along the way. */
  progress?: Progress;
  /**
   * Aborts when the turn has run out of time. The turn then counts as a
   * blank moment, whatever the mind goes on to do.
   */
  signal?: AbortSignal;
  /**
   * Bigfish must stay in bed until this moment, whatever the time of day. It
   * is how the day's spending limit stops the mind.
   */
  restUntil?: number | null;
  /** Finds what an observation brings to mind. Without it, nothing does. */
  remember?: (observation: Observation) => Remembered;
  /**
   * Why something the world would let Bigfish do cannot be done after all,
   * for a reason the world knows nothing of, or null if it can. Writing on
   * X is such a thing: the world says whether Bigfish is at the old computer
   * with words that could go out, and only the server knows whether there
   * is anywhere for them to go.
   */
  barred?: (action: Action, at: number) => string | null;
}

/**
 * The gap between turns when Bigfish is full of energy, and when worn out. It
 * only matters when Bigfish is at a loose end: most turns come as something
 * Bigfish was doing ends, and those take minutes.
 */
const QUICKEST_BEAT_MS = 20 * SECOND;
const SLOWEST_BEAT_MS = 90 * SECOND;

/** After a failed turn, wait this long, doubling each time up to the cap. */
const FAILURE_BACKOFF_MS = 5 * SECOND;
const FAILURE_BACKOFF_CAP_MS = 10 * MINUTE;

/** The inbox never holds more than this, however long the mind is away. */
const INBOX_LIMIT = 20;

/** How long until the next turn: shorter the livelier Bigfish feels. */
const beatDelay = (energy: number): number => {
  const liveliness = (energy + 1) / 2;

  return Math.round(
    SLOWEST_BEAT_MS - (SLOWEST_BEAT_MS - QUICKEST_BEAT_MS) * liveliness
  );
};

/** Each older turn counts for this much of the one after it. */
const CACHE_MEMORY = 0.9;

/** Fewer recent tokens than this is too little to judge the cache by. */
const CACHE_MIN_TOKENS = 20_000;

/** The share of input the prompt cache is expected to cover. */
const EXPECTED_CACHED_SHARE = 0.6;

/** With no help from the cache, the gaps between turns grow by this much. */
const SLOWEST_PACE = 4;

const tally = (cache: CacheTally, spend: Spend | null): CacheTally =>
  spend === null
    ? cache
    : {
        cached: cache.cached * CACHE_MEMORY + spend.usage.cached,
        input: cache.input * CACHE_MEMORY + spend.usage.input,
      };

/** The tally with a turn's own cost, and any earlier costs it brought. */
const tallyAll = (
  cache: CacheTally,
  spend: Spend | null,
  settled: readonly Settled[]
): CacheTally => {
  let sum = tally(cache, spend);

  for (const earlier of settled) {
    sum = tally(sum, earlier.spend);
  }

  return sum;
};

/**
 * How much longer than usual to leave between turns: 1 when the prompt cache
 * is doing its job, more as it does less. Uncached input costs many times
 * more, so a mind that has lost its cache should think less often.
 */
export const paceOf = (cache: CacheTally): number => {
  if (cache.input < CACHE_MIN_TOKENS) {
    return 1;
  }

  const share = cache.cached / cache.input;

  const shortfall =
    Math.max(0, EXPECTED_CACHED_SHARE - share) / EXPECTED_CACHED_SHARE;

  return 1 + (SLOWEST_PACE - 1) * shortfall;
};

const backoff = (failures: number): number =>
  Math.min(FAILURE_BACKOFF_CAP_MS, FAILURE_BACKOFF_MS * 2 ** (failures - 1));

const isUnderWay = (activity: Activity, at: number): boolean =>
  activity.endsAt !== null && activity.endsAt > at;

/** The words an action carries that are Bigfish's own, if it carries any. */
const wordsOf = (action: Action): string | null => {
  if (
    action.type === "say" ||
    action.type === "post" ||
    action.type === "reply"
  ) {
    return action.text;
  }

  if (action.type === "make") {
    return action.what;
  }

  return action.type === "browse" ? action.topic : null;
};

/** What the mind is told when its words did not pass the check. */
const UNSAYABLE =
  "The words would not come out. Say something else, or nothing.";

/** What it is told when it tries to act after its turn has ended. */
const OVER = "That turn is over.";

/** The thought as it may be shown: one that fails the check is kept to Bigfish. */
const shownThought = async (
  mind: Mind,
  thought: string | null
): Promise<string | null> =>
  thought !== null && (await isFitToShow(mind.moderate, thought))
    ? thought
    : null;

const describe = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** Rejects once the signal aborts, and never does anything else. */
const whenAborted = (signal: AbortSignal): Promise<never> =>
  // oxlint-disable-next-line promise/avoid-new -- a signal has no promise of its own.
  new Promise((_resolve, reject) => {
    const stop = (): void => {
      reject(new TurnError("The turn took too long."));
    };

    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener("abort", stop, { once: true });
    }
  });

/** The mind's turn, or a failure if the signal aborts before it is done. */
const withinTime = async (
  thinking: Promise<Turn>,
  signal: AbortSignal | undefined
): Promise<Turn> => {
  if (!signal) {
    return await thinking;
  }

  try {
    return await Promise.race([thinking, whenAborted(signal)]);
  } finally {
    // A mind that is still going is left to it. What it does next is ignored.
    // oxlint-disable-next-line promise/prefer-await-to-then -- nobody waits for it.
    thinking.catch(() => null);
  }
};

/** A turn that is started this many times without ending is given up on. */
const MAX_ATTEMPTS = 3;

/**
 * News that will not wait for a sit to end: something a visitor left, which
 * Bigfish has just looked at.
 */
export const isGiftNews = (event: WorldEvent): boolean => event.kind === "gift";

/**
 * The world with what Bigfish last said taken down. What Bigfish says is up for
 * as long as the thought of the same turn is, and goes when that does.
 */
const hushed = (world: World): World =>
  world.said === null ? world : { ...world, said: null };

/**
 * A heartbeat that does not involve the mind: it is bedtime, or Bigfish is busy
 * and nothing new has happened. Null means the mind is due a turn.
 */
const settle = (
  world: World,
  loop: LoopState,
  events: WorldEvent[],
  at: number,
  restUntil: number | null
): Beat | null => {
  const resting = restUntil !== null && at < restUntil;

  // Bedtime is the world's rule, not the mind's choice.
  if (
    isSleepTime(at) ||
    resting ||
    world.creature.activity.kind === "sleeping"
  ) {
    const bed = putToBed(world, at, resting ? restUntil : at);
    const all = [...events, ...bed.events];
    const { activity } = bed.world.creature;

    // The walk home and the sleep are the world's doing, and no thought of
    // Bigfish's was about them.
    const sameAsBefore =
      activity.kind !== "sleeping" &&
      activity.startedAt === world.creature.activity.startedAt;

    return {
      events: all,
      loop: {
        ...loop,
        inbox: [...loop.inbox, ...all].slice(-INBOX_LIMIT),
        nextBeatAt: activity.endsAt ?? at + QUICKEST_BEAT_MS,
        thought: sameAsBefore ? loop.thought : null,
      },
      turn: null,
      world: sameAsBefore ? bed.world : hushed(bed.world),
    };
  }

  // So is the sea, when it comes back in over where Bigfish is standing.
  const driven = turnBack(world, at);

  if (driven !== null) {
    const all = [...events, ...driven.events];

    return {
      events: all,
      loop: {
        ...loop,
        inbox: [...loop.inbox, ...all].slice(-INBOX_LIMIT),
        nextBeatAt:
          driven.world.creature.activity.endsAt ?? at + QUICKEST_BEAT_MS,
        thought: null,
      },
      turn: null,
      world: hushed(driven.world),
    };
  }

  // Part-way through something with nothing new to react to: leave Bigfish be.
  // A sit can be dropped, so it is cut short for news of a gift. Anything
  // else is finished first, and the news is heard when it is.
  const { activity } = world.creature;
  const roused = activity.kind === "waiting" && loop.inbox.some(isGiftNews);

  if (isUnderWay(activity, at) && events.length === 0 && !roused) {
    return {
      events,
      loop: { ...loop, nextBeatAt: activity.endsAt ?? at },
      turn: null,
      world,
    };
  }

  return null;
};

/** Gives the mind its turn, saving each step of it as it happens. */
const takeTurn = async (
  start: Beat,
  mind: Mind,
  at: number,
  progress: Progress,
  { barred, remember, signal }: BeatOptions
): Promise<Beat> => {
  const { events, loop } = start;
  // What Bigfish said last turn goes as a new one begins, as its thought does.
  // A turn picked up part-way through keeps what it has already said.
  let current = loop.pending === null ? hushed(start.world) : start.world;
  let over = false;
  const inbox = [...loop.inbox, ...events].slice(-INBOX_LIMIT);

  // A turn already begun is picked up where it was. Otherwise this is a new one.
  let pending: PendingTurn =
    loop.pending === null
      ? { accepted: null, action: null, attempts: 1, heartbeat: loop.turns + 1 }
      : { ...loop.pending, attempts: loop.pending.attempts + 1 };

  const { heartbeat } = pending;

  // The last turn's thought goes as this one begins. A turn that ends with
  // nothing to say, or goes wrong, then leaves nothing up.
  const begun: LoopState = {
    ...loop,
    inbox,
    pending,
    thought: null,
    turns: heartbeat,
  };

  let saved = 0;

  const save = (
    state: LoopState,
    done: Done | null,
    turn: TurnRecord | null,
    settled: readonly Settled[] = []
  ) => {
    progress.save({
      done,
      events: events.slice(saved),
      loop: state,
      settled,
      turn,
      world: current,
    });
    saved = events.length;
  };

  const end = (
    state: LoopState,
    turn: TurnRecord,
    settled: readonly Settled[]
  ): Beat => {
    over = true;
    save(state, null, turn, settled);

    return { events, loop: state, turn, world: current };
  };

  const record = (): TurnRecord => ({
    accepted: pending.accepted,
    action: pending.action,
    at,
    error: null,
    heartbeat,
    ok: false,
    spend: null,
    thought: null,
  });

  /** A turn that goes wrong is a blank moment. Wait longer each time. */
  const fail = (
    error: string,
    spend: Spend | null,
    settled: readonly Settled[]
  ): Beat => {
    const failures = loop.failures + 1;

    return end(
      {
        ...begun,
        cache: tallyAll(loop.cache, spend, settled),
        failures,
        nextBeatAt: at + backoff(failures),
        pending: null,
      },
      { ...record(), error, spend },
      settled
    );
  };

  if (pending.attempts > MAX_ATTEMPTS) {
    return fail("The turn was interrupted too many times.", null, []);
  }

  // Saved before the mind is asked, so a restart knows a turn was under way.
  save(begun, null, null);

  const perform = async (call: ActionCall): Promise<ActionResult> => {
    // A call that was carried out before a restart gets the answer it got then.
    const before = progress.resultOf(call.id);

    if (before !== null) {
      return before;
    }

    if (over) {
      return { ok: false, reason: OVER };
    }

    if (pending.action !== null) {
      return { ok: false, reason: "You can only do one thing each turn." };
    }

    const { action } = call;
    pending = { ...pending, accepted: false, action: labelAction(action) };

    let result: ActionResult = { ok: false, reason: UNSAYABLE };
    // Words that fail the check are never said or looked up, so nobody sees
    // them and they are sent nowhere.
    const words = wordsOf(action);
    const fit = words === null || (await isFitToShow(mind.moderate, words));

    // The turn can run out of time while its words are being checked. It has
    // been saved as a blank moment by then, so nothing is done and nothing
    // more is saved.
    if (over) {
      return { ok: false, reason: OVER };
    }

    if (fit) {
      const outcome = act(current, action, at);

      // What the world allows may still be out of reach. The world's own
      // refusal comes first, and one from outside it leaves the world as it
      // was: nothing was begun.
      const why = outcome.result.ok ? (barred?.(action, at) ?? null) : null;

      if (why === null) {
        current = outcome.world;
        events.push(...outcome.events);
        ({ result } = outcome);
      } else {
        result = { ok: false, reason: why };
      }
    }

    pending = { ...pending, accepted: result.ok };
    // The action and the world it left are saved as one, before the mind
    // hears how it went.
    save(
      { ...begun, pending },
      { action, at, callId: call.id, heartbeat, result },
      null
    );

    return result;
  };

  try {
    const seen = observe(current, at, heartbeat, inbox);
    const shown = { ...seen, ...remember?.(seen) };

    const turn = await withinTime(
      mind.takeTurn(shown, perform, signal),
      signal
    );

    const spend = turn.spend ?? null;
    const settled = turn.settled ?? [];
    const cache = tallyAll(loop.cache, spend, settled);
    const thought = await shownThought(mind, turn.thought);
    const next = current.creature.activity;
    const delay = beatDelay(energyOf(current.creature));
    // A mind that is costing more than it should gets its turns further apart.
    const extra = Math.round((paceOf(cache) - 1) * delay);

    return end(
      {
        cache,
        failures: 0,
        // The mind has now seen everything, including how its action went.
        inbox: [],
        nextBeatAt:
          (isUnderWay(next, at) ? (next.endsAt ?? at) : at + delay) + extra,
        pending: null,
        thought,
        turns: heartbeat,
      },
      { ...record(), ok: true, spend, thought },
      settled
    );
  } catch (error) {
    return error instanceof TurnError
      ? fail(error.message, error.spend, error.settled)
      : fail(describe(error), null, []);
  }
};

export const beat = async (
  world: World,
  loop: LoopState,
  mind: Mind,
  at: number,
  options: BeatOptions = {}
): Promise<Beat> => {
  const progress = options.progress ?? NO_PROGRESS;
  const advanced = advanceWorld(world, at);
  const events = [...advanced.events];

  // A turn that was under way is finished before anything else is decided.
  const settled =
    loop.pending === null
      ? settle(advanced.world, loop, events, at, options.restUntil ?? null)
      : null;

  if (settled !== null) {
    progress.save({ ...settled, done: null, settled: [] });

    return settled;
  }

  return await takeTurn(
    { events, loop, turn: null, world: advanced.world },
    mind,
    at,
    progress,
    options
  );
};
