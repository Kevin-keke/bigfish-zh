import { Agent } from "agents";
import type { Connection } from "agents";
import OpenAI from "openai";

import type { Action } from "../world/actions.ts";
import { rouse } from "../world/actions.ts";
import type {
  AdminGifts,
  AdminPage,
  Busy,
  Configured,
  GiftRemoval,
  HappeningAnswer,
  LookBack,
  TestTold,
  XConnect,
  XOutcome,
  XSeen,
} from "../world/admin.ts";
import {
  FAILURES_SHOWN,
  SPEND_DAYS_SHOWN,
  X_CALLBACK,
} from "../world/admin.ts";
import {
  DAY_MS,
  MINUTE,
  SECOND,
  dayStartAt,
  describeSpan,
  isLastSleep,
  isSleepTime,
  nextDayAt,
} from "../world/clock.ts";
import { dayBeganAt, dayNumber } from "../world/creature.ts";
import { describeDoing } from "../world/describe.ts";
import { energyOf, moodOf } from "../world/feelings.ts";
import type { GiftKind } from "../world/gifts.ts";
import {
  GIFTS_PER_ADDRESS,
  GIFTS_PER_VISITOR,
  TRIES_PER_ADDRESS,
  TRIES_PER_VISITOR,
  GIFTS_SHOWN,
  GIFTS_WAITING,
  LETTERBOX_PLACE,
  PICTURE_TYPE,
  atLetterbox,
  isAwake,
  tidyName,
  tidyNote,
} from "../world/gifts.ts";
import { MADE_RECALLED, MADE_TYPE } from "../world/made.ts";
import type {
  BrainPage,
  DiaryPage,
  GalleryPage,
  GiftAnswer,
  GiftRefusal,
  GiftsPage,
  MemoriesPage,
  OwnGiftsPage,
} from "../world/pages.ts";
import {
  POSTS_PER_DAY,
  POST_REST_MS,
  REPLIES_PER_DAY,
  sameHandle,
  tidyHandle,
  tidyPost,
} from "../world/posts.ts";
import type { ClockMessage, ViewerState } from "../world/viewer.ts";
import { CLOCK_MESSAGE, VIEWER_EVENTS } from "../world/viewer.ts";
import type { World, WorldEvent } from "../world/world.ts";
import { advanceWorld, createWorld } from "../world/world.ts";
import { happening, spendDays, tidyHappening } from "./admin.ts";
import {
  REAL_DAY_MS,
  readBudget,
  restUntil,
  spendingDayStart,
} from "./budget.ts";
import type { ClockAnchor } from "./clock-anchor.ts";
import { anchorFor, readClock } from "./clock-anchor.ts";
import {
  clearPaused,
  latestTurns,
  pausedSince,
  pruneTurns,
  saveTold,
  setPaused,
  spendSince,
  spentEver,
  toldOf,
} from "./db/admin.ts";
import {
  abandonJudging,
  addGift,
  addRefused,
  beginJudging,
  emptyLetterbox,
  endJudging,
  forgetPicture,
  forgetSources,
  giftById,
  giftCount,
  giftsOf,
  giftsOnMap,
  inLetterbox,
  keptGifts,
  latestGifts,
  leftBy,
  leftFrom,
  markGiftTold,
  toldBefore,
  triedBy,
  triedFrom,
  nextToLookAt,
  removeGift,
  wasTurnedAway,
  shownPicture,
  toldOfGift,
  turnAway,
  unseenCount,
  unshownPictures,
  untoldGifts,
} from "./db/gifts.ts";
import type { MakeEnd } from "./db/makes.ts";
import {
  beginMake,
  endMake,
  madeCount,
  madeThings,
  madeTitles,
  markMakeTold,
  nextMake,
  queueMake,
  shownMade,
  thingMadeOn,
  untoldMakes,
} from "./db/makes.ts";
import {
  abandonReads,
  abandonSleeps,
  appendEvents,
  beginRead,
  beginSleep,
  endRead,
  endSleep,
  eventsBetween,
  findAction,
  loadClock,
  loadLoop,
  loadMemory,
  loadQuestions,
  loadMind,
  loadSeal,
  loadSettings,
  loadWorld,
  loadX,
  logThought,
  logTurn,
  migrate,
  missedDay,
  recentEvents,
  recordAction,
  saveClock,
  saveLoop,
  saveMemory,
  saveQuestions,
  saveMind,
  saveSeal,
  saveSettings,
  saveWorld,
  saveX,
  loadInterests,
  markTold,
  nextRead,
  queueRead,
  saveInterests,
  settleTurn,
  snapshotMemory,
  spentSince,
  thoughtsOn,
  untoldReads,
} from "./db/store.ts";
import type { Looked } from "./db/store.ts";
import type { Mention, Queued } from "./db/x.ts";
import {
  abandonPosts,
  abandonWeighing,
  beginPost,
  beginWeighing,
  endPost,
  endWeighing,
  forgetMentions,
  hush,
  isQuiet,
  lapseMentions,
  markMentionTold,
  markPostTold,
  mentionFrom,
  mentionsHeld,
  mentionsReadSince,
  nextMention,
  nextPost,
  queuePost,
  takeMention,
  takenInFrom,
  untoldMentions,
  untoldPosts,
  waitingMentions,
  writtenOn,
} from "./db/x.ts";
import { diaryOf } from "./diary.ts";
import type { Found } from "./gifts.ts";
import {
  adminView,
  keptView,
  newsOfGifts,
  ownView,
  pictureKey,
  pictureUrl,
  withoutNews,
} from "./gifts.ts";
import type { LoopState, Step } from "./heartbeat.ts";
import { beat, createLoop, isGiftNews } from "./heartbeat.ts";
import type { Judge, Judged } from "./jobs/gifts.ts";
import { createJudge, fitJudged } from "./jobs/gifts.ts";
import { createChatMaker } from "./jobs/maker-chat.ts";
import type { Checked, Maker } from "./jobs/maker.ts";
import { createMaker, fitMade } from "./jobs/maker.ts";
import type { Reader } from "./jobs/reader.ts";
import { createReader, fitReading } from "./jobs/reader.ts";
import type { Sleeper } from "./jobs/sleep.ts";
import { composeDay, createSleeper, fitOnly } from "./jobs/sleep.ts";
import type { Making } from "./makes.ts";
import { madeKey, madeView, newsOfMake } from "./makes.ts";
import { remember, wonder } from "./memory/cue.ts";
import {
  feed,
  isLasting,
  keenest,
  lastingOf,
  takenFrom,
} from "./memory/interests.ts";
import { SLOTS, consolidate, strengthOn } from "./memory/memory.ts";
import {
  NO_MUSING,
  carriedOf,
  reflect,
  settledOf,
} from "./memory/questions.ts";
import { PERSONA } from "./mind/brief.ts";
import { isDeepSeek, deepSeekClient } from "./mind/chat-client.ts";
import { createChatMind } from "./mind/chat-mind.ts";
import { loadChatState, saveChatState } from "./mind/chat-state.ts";
import { PRICES } from "./mind/cost.ts";
import type { Mind, Spend } from "./mind/mind.ts";
import { TurnError } from "./mind/mind.ts";
import type { Moderate } from "./mind/moderation.ts";
import {
  createModerator,
  createPictureModerator,
  isFitToShow,
  trustWords,
} from "./mind/moderation.ts";
import type { Observation } from "./mind/observation.ts";
import { createSessionMind } from "./mind/session-mind.ts";
import { createWanderer } from "./mind/wanderer.ts";
import { cleanDrawing, cleanPicture } from "./pictures.ts";
import { changeSettings } from "./settings.ts";
import type { Settings, SettingsAsked } from "./settings.ts";
import { markOf, newVisitorId, visitorOf } from "./visitors.ts";
import type { Teller, Vitals } from "./watch.ts";
import {
  TEST_LINE,
  WELL,
  describeTrouble,
  tellerFor,
  troubleOf,
} from "./watch.ts";
import type { Ask, Mentioned, XAccount, XApp } from "./x-api.ts";
import {
  XError,
  authorizeUrl,
  challengeFor,
  exchangeCode,
  randomWord,
  readMentions,
  refreshTokens,
  revokeToken,
  sendPost,
  whoAmI,
} from "./x-api.ts";
import type { Dropped, XSettings } from "./x.ts";
import {
  MENTIONS_ASKED,
  MENTIONS_EVERY_MS,
  MENTIONS_KEPT_DAYS,
  MENTIONS_PER_AUTHOR,
  MENTIONS_READ_PER_DAY,
  MENTIONS_WAITING,
  MENTION_ATTEMPTS,
  MENTION_RETRY_MS,
  MENTION_WAITS_MS,
  SIGN_IN_MS,
  lookBackFrom,
  needsRenewing,
  newsOfMention,
  newsOfPost,
  readXSettings,
  sift,
} from "./x.ts";

/** How often the loop checks whether a heartbeat is due, in seconds. */
const TICK_SECONDS = 2;

/** With the clock sped up for development, check as often as allowed. */
const FAST_TICK_SECONDS = 1;

/**
 * The clock scale `wrangler.jsonc` gives, as a number. Anything that is not
 * a positive number is a clock that runs like a real one.
 */
const configScaleOf = (value: string | undefined): number => {
  const scale = Number(value);

  return Number.isFinite(scale) && scale > 0 ? scale : 1;
};

/** A turn that runs longer than this is given up on. */
const TURN_LIMIT_MS = 25_000;

/** No single request to the model's API may take longer than this. */
const REQUEST_LIMIT_MS = 20_000;

/** How hard the model thinks: the least that was found to behave. */
const MIND_EFFORT = "low";

/** Going over a day is given up on if it takes longer than this. */
const SLEEP_LIMIT_MS = 120_000;
const SLEEP_EFFORT = "low";

/** Looking something up is given up on if it takes longer than this. */
const READ_LIMIT_MS = 30_000;
const READER_EFFORT = "low";

/** How many of the things Bigfish has been curious about the mind is told. */
const CURIOUS_SHOWN = 3;

/** How many of the things Bigfish keeps coming back to a new session is told. */
const LASTING_SHOWN = 3;

/** How many of the things Bigfish is curious about the page of its mind shows. */
const CURIOUS_LISTED = 8;

/** Looking at a gift is given up on if it takes longer than this. */
const JUDGE_LIMIT_MS = 30_000;
const JUDGE_EFFORT = "low";

/** A gift that could not be looked at is tried this many times in all. */
const JUDGE_ATTEMPTS = 3;

/** How long a gift that could not be looked at is left alone, in world time. */
const JUDGE_RETRY_MS = 10 * MINUTE;
const MAKER_EFFORT = "low" as const;

/** Starting on a thing is given up on if it takes longer than this. */
const MAKE_BEGIN_LIMIT_MS = 20_000;

/** How often a thing that is being made is looked in on, in real time. */
const MAKE_CHECK_MS = 5000;

/** One look in on it is given up on if it takes longer than this. */
const MAKE_CHECK_LIMIT_MS = 30_000;

/** A thing that is not made within this long, in real time, is given up on. */
const MAKE_LIMIT_MS = 5 * 60_000;

/**
 * How long a paused Bigfish is sent to bed for, in Bigfish's time. Resuming ends
 * it sooner, and a pause that outlasts it sends Bigfish back to bed.
 */
const PAUSE_REST_MS = 30 * DAY_MS;

/** How many real days of turns the log keeps. */
const TURN_LOG_DAYS = 7;

/** How many of the things Bigfish has made the gallery shows. */
const MADE_SHOWN = 60;

/** How many of the things Bigfish has kept the gifts page shows. */
const KEPT_SHOWN = 48;

/** How many of their own gifts a visitor is shown. */
const OWN_SHOWN = 12;

/** What is kept of a thing a session made: its words and its picture. */
type Kept = Pick<MakeEnd, "error" | "made" | "picture">;

const nothingMade = (error: string | null): Kept => ({
  error,
  made: null,
  picture: null,
});

/** The checks a gift has to pass before anything of it is stored. */
export interface GiftChecks {
  /** For a note, and the name a visitor goes by. */
  words: Moderate;
  /** For a picture, given as a data URL. */
  picture: Moderate;
}

/** What a visitor is asking to leave, as it came from their browser. */
export interface Offer {
  /** The request's `Cookie` header, which says who the visitor is. */
  cookie: string | null;
  /**
   * The network the request came from, or null where nothing said. It is
   * counted by and never kept: see `#sourceOf`.
   */
  from: string | null;
  name: string;
  kind: GiftKind;
  note: string | null;
  picture: Uint8Array | null;
}

/** Who something is left by, as far as the counting of it goes. */
interface Giver {
  /** The visitor's ID from their cookie. */
  visitor: string;
  /** The mark for where it is sent from today, or null where nothing said. */
  source: string | null;
}

/** How many more of a day's gifts may be left, once its tries are counted. */
const stillToLeave = (
  tried: number,
  tries: number,
  left: number,
  gifts: number
): number => (tried >= tries ? 0 : Math.max(0, gifts - left));

/** A visitor's cookie, for a visitor who has not been given one yet. */
interface Sealed {
  /** The value to keep in the cookie, or null if they have one already. */
  sealed: string | null;
}

const refuse = (why: GiftRefusal): GiftAnswer => ({ ok: false, why });

/** What a visitor offered, made tidy and safe to keep. */
interface Tidy {
  kind: GiftKind;
  name: string;
  note: string | null;
  /** A picture with everything but the picture itself taken out. */
  bytes: Uint8Array | null;
}

/** Whether tidying an offer gave the reason it cannot be taken. */
const isRefusal = (tidy: Tidy | GiftRefusal): tidy is GiftRefusal =>
  typeof tidy === "string";

/** Tidies what was offered, or says why it cannot be taken. */
const tidyOffer = (offer: Offer): Tidy | GiftRefusal => {
  const name = tidyName(offer.name);

  if (offer.kind === "note") {
    const note = tidyNote(offer.note ?? "");

    return note === null ? "empty" : { bytes: null, kind: "note", name, note };
  }

  const cleaned = cleanPicture(offer.picture ?? new Uint8Array());

  return cleaned.ok
    ? { bytes: cleaned.bytes, kind: "picture", name, note: null }
    : "picture";
};

/** What Bigfish is told, and viewers are shown, when a look is over. */
const newsOf = (looked: Looked, at: number): WorldEvent => {
  const { reading } = looked;

  if (reading !== null) {
    return {
      at,
      kind: "read",
      link: reading.url,
      text: `Bigfish read \u201C${reading.title}\u201D on ${reading.site}: ${reading.summary}`,
    };
  }

  return {
    at,
    kind: "read",
    text: looked.ok
      ? `Bigfish looked up \u201C${looked.topic}\u201D and found nothing worth reading.`
      : "The old computer froze before Bigfish could read anything.",
  };
};

/** A day that could not be gone over is tried once more, after a pause. */
const SLEEP_ATTEMPTS = 2;
const SLEEP_RETRY_MS = 60_000;

/**
 * With this little of the day's last sleep left, the day is gone over even
 * if Bigfish has not got to bed. The sleep is only half an hour, and something
 * long begun just before it can take the whole of it.
 */
const LAST_CALL_MS = 5 * MINUTE;

/** A day to go over, and the stretch of the island's time it took up. */
interface Due {
  day: number;
  from: number;
  until: number;
}

const UINT32_RANGE = 4_294_967_296;

/**
 * The header in which the Agents SDK names a child for a connection to be
 * passed to. It sets it itself, after asking `onBeforeSubAgent`, and does not
 * ask again when it finds it already there.
 */
const CHILD_HEADER = "x-cf-agents-subagent-url";

/** Where the jobs beside the mind put a line worth noticing: the logs. */
const warn = (line: string): void => {
  console.warn(line);
};

/** Why something went wrong, in a line. */
const whyOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** X turning something down is final. Not being reached at all may pass. */
const isRefused = (cause: unknown): boolean =>
  cause instanceof XError && cause.status >= 400 && cause.status < 500;

/** What stands between the world and X: the real thing, unless a test says. */
const askX: Ask = async (url, init) => await fetch(url, init);

/**
 * Waits for work that was begun without being waited on, a heartbeat or one
 * of the jobs beside it, then makes room for the next of its kind.
 */
const settle = async (
  work: Promise<void>,
  failed: string,
  makeRoom: () => void
): Promise<void> => {
  try {
    await work;
  } catch (error) {
    // The loop carries on at the next tick. This is here to be noticed.
    console.error(failed, error);
  } finally {
    makeRoom();
  }
};

/**
 * The whole of Bigfish: the world, the loop that keeps it moving, and the state
 * viewers watch. There is one instance, and everything it knows is in its
 * own SQLite database, so it picks up where it left off after a restart.
 */
export class CreatureAgent extends Agent<Env, ViewerState | null> {
  initialState: ViewerState | null = null;

  /** Created on first use, because it needs the world's seed. */
  #mind: Mind | null = null;

  /** Read from storage on first use, then kept for as long as we're awake. */
  #anchor: ClockAnchor | null = null;

  /** The heartbeat that is running now, if one is. There is only ever one. */
  #beating: Promise<void> | null = null;

  /** What goes over each day while Bigfish sleeps, once it is known if anything does. */
  #sleeper: Sleeper | null | undefined;

  /** The going-over that is under way now, if one is. */
  #sleeping: Promise<void> | null = null;

  /** A client for OpenAI's API, once it is known if there is a key for one. */
  #client: OpenAI | null | undefined;

  /** What looks things up on the web, once it is known if anything does. */
  #reader: Reader | null | undefined;

  /** The look that is under way now, if one is. */
  #reading: Promise<void> | null = null;

  /** What looks at gifts, once it is known if anything does. */
  #judge: Judge | null | undefined;

  /** The checks on gifts as they arrive, once it is known if there are any. */
  #checks: GiftChecks | null | undefined;

  /** The gift that is being looked at now, if one is. */
  #judging: Promise<void> | null = null;

  /** How many gifts' pictures are on their way to the bucket at this moment. */
  #storing = 0;

  /** What makes things at the workbench, once it is known if anything does. */
  #maker: Maker | null | undefined;

  /** The start on a thing, or the look in on one, that is under way now. */
  #making: Promise<void> | null = null;

  /** When the thing being made was last looked in on, in real time. */
  #madeCheckedAt = 0;

  /** How X is asked for things. Only tests swap it for something else. */
  #xAsk: Ask = askX;

  /** The post that is being sent to X, if one is. */
  #posting: Promise<void> | null = null;

  /** The look at what has been written to Bigfish on X, if one is under way. */
  #asking: Promise<void> | null = null;

  /** The thing written to Bigfish that is being looked at, if one is. */
  #weighing: Promise<void> | null = null;

  /** The renewal of the sign-in to X that is under way, if one is. */
  #renewing: Promise<string | null> | null = null;

  /** The real time of the last tick, if there has been one since a restart. */
  #tickedAt: number | null = null;

  /** The real day the turn log was last pruned on, by when it began. */
  #prunedOn: number | null = null;

  /** What sends word of trouble, if the tests have swapped one in. */
  #teller: Teller | null = null;

  /** The look over the world that is under way now, if one is. */
  #watching: Promise<void> | null = null;

  get #sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  /** What an admin has changed about how the island runs. */
  #kept(): Settings {
    return loadSettings(this.#sql);
  }

  /**
   * How many world milliseconds pass for each real one. An admin's setting
   * wins over the configuration, and the configuration over one.
   */
  get #clockScale(): number {
    const kept = this.#kept().clockScale;

    if (kept !== null) {
      return kept;
    }

    return configScaleOf(this.env.CLOCK_SCALE);
  }

  /** The clock's anchor, read from storage the first time it is needed. */
  #clock(real: number): ClockAnchor {
    if (this.#anchor === null) {
      const stored = loadClock(this.#sql);
      this.#anchor = anchorFor(stored, this.#clockScale, real);

      if (this.#anchor !== stored) {
        saveClock(this.#sql, this.#anchor);
      }
    }

    return this.#anchor;
  }

  /** The world time right now. */
  #now(): number {
    const real = Date.now();

    return readClock(this.#clock(real), real);
  }

  /**
   * The most a day may cost, in dollars, or null for no limit of its own. An
   * admin's setting wins over the configuration.
   */
  get #budget(): number | null {
    const kept = this.#kept().budget;

    return kept ?? readBudget(this.env.DAILY_BUDGET_DOLLARS);
  }

  /**
   * The world time until which Bigfish must stay in bed because the mind has
   * spent its money for the day, or null if it has not.
   */
  #spentUntil(real: number): number | null {
    const budget = this.#budget;
    const spent = spentSince(this.#sql, spendingDayStart(real));

    return restUntil(budget, spent, real, this.#clock(real));
  }

  /**
   * The world time until which Bigfish must stay in bed, or null if Bigfish
   * need not. A paused Bigfish is kept there just as one out of money is, and
   * for the same reason nothing that costs money is started.
   */
  #restUntil(real: number): number | null {
    return pausedSince(this.#sql) === null
      ? this.#spentUntil(real)
      : readClock(this.#clock(real), real) + PAUSE_REST_MS;
  }

  async onStart(): Promise<void> {
    // There is one Bigfish, and it is nobody's child. The Agents SDK can start
    // an object inside another, with storage of its own, and a copy of the
    // world begun that way would have a mind and a day's money of its own.
    // Nothing here asks for one, so one that is asked to start does not.
    if (this.parentPath.length > 0) {
      throw new Error("There is one Bigfish, and it has no children.");
    }

    migrate(this.#sql);
    // Whatever was going over a day, looking something up or looking at a
    // gift when the server stopped has gone with it.
    abandonSleeps(this.#sql);
    abandonReads(this.#sql);
    abandonJudging(this.#sql);
    // A post that was on its way to X is never sent again, and what was
    // being looked at from there is looked at afresh.
    abandonPosts(this.#sql);
    abandonWeighing(this.#sql);

    if (loadWorld(this.#sql) === null) {
      const at = this.#now();
      const seed = Math.floor(Math.random() * UINT32_RANGE);
      this.ctx.storage.transactionSync(() => {
        saveWorld(this.#sql, createWorld(seed, at));
        saveLoop(this.#sql, createLoop(at));
      });
    }

    // Viewers are sent the world as this version of the code describes it.
    this.#publish();

    // A recurring tick drives the loop, so it can't quietly stop the way a
    // chain of one-off schedules would if one of them failed.
    const seconds = this.#clockScale > 1 ? FAST_TICK_SECONDS : TICK_SECONDS;
    const schedules = await this.listSchedules({ type: "interval" });

    const stale = schedules.filter(
      (schedule) =>
        schedule.callback === "tick" &&
        schedule.type === "interval" &&
        schedule.intervalSeconds !== seconds
    );

    await Promise.all(
      stale.map((schedule) => this.cancelSchedule(schedule.id))
    );
    await this.scheduleEvery(seconds, "tick");
    await this.#removeCopies();
    await this.#clearPictures();
  }

  /**
   * Takes away any copy of the world that was started inside this one, and
   * all it kept. None can be started now. Before that was so, a request
   * could start one, so a world that began then is looked over as it wakes.
   */
  async #removeCopies(): Promise<void> {
    const copies = this.listSubAgents(CreatureAgent);

    if (copies.length === 0) {
      return;
    }

    await Promise.all(
      copies.map(({ name }) => this.deleteSubAgent(CreatureAgent, name))
    );
    warn(
      `${copies.length} copies of the world had been started inside this one, by requests that should not have been answered. They have been removed.`
    );
  }

  /**
   * A request that carries the SDK's own word for a child to start. The
   * Worker lets none through, and this refuses any that reached the object
   * some other way.
   */
  async fetch(request: Request): Promise<Response> {
    return request.headers.has(CHILD_HEADER)
      ? new Response("Not found", { status: 404 })
      : await super.fetch(request);
  }

  /** Nothing is let through to a child, because there are none. */
  // oxlint-disable-next-line class-methods-use-this -- overrides an Agent hook.
  onBeforeSubAgent(): Promise<Response> {
    return Promise.resolve(new Response("Not found", { status: 404 }));
  }

  /** Viewers watch. Nothing a viewer sends can change anything. */
  // oxlint-disable-next-line class-methods-use-this -- overrides an Agent hook.
  shouldConnectionBeReadonly(): boolean {
    return true;
  }

  onConnect(connection: Connection): void {
    const message: ClockMessage = { now: this.#now(), type: CLOCK_MESSAGE };
    connection.send(JSON.stringify(message));
  }

  /** Starts whatever is due. Called by the recurring schedule. */
  tick(): void {
    const real = Date.now();
    this.#tickedAt = real;
    this.prune(real);
    const at = readClock(this.#clock(real), real);
    this.tellReads(at);
    this.tellGifts(at);
    this.tellMakes(at);
    this.tellPosts(at);
    this.tellMentions(at, real);
    this.startRead();
    this.startJudging(at);
    this.tendMake();
    this.startPost();
    this.checkMentions(real);
    this.startWeighing(real);
    this.startSleep(at);
    this.startBeat(at);
  }

  /**
   * Starts looking up the next thing Bigfish asked the old computer for, if
   * anything is waiting, and returns without waiting for it.
   */
  startRead(): boolean {
    const world = loadWorld(this.#sql);
    const next = this.#reading === null ? nextRead(this.#sql) : null;

    if (world === null || next === null) {
      return false;
    }

    const reader = this.#readerFor(world.seed);

    // It costs money, so nothing is looked up once the day's is spent.
    if (reader === null || this.#restUntil(Date.now()) !== null) {
      endRead(this.#sql, next.id, {
        error: "There was nothing to look it up with.",
        ms: 0,
        ok: false,
        reading: null,
        spend: null,
      });

      return false;
    }

    beginRead(this.#sql, next.id);
    this.#mind ??= this.#createMind(world.seed);
    const { moderate } = this.#mind;
    this.#reading = settle(
      this.runFiber("read", () =>
        this.#look(reader, moderate, next.id, next.topic)
      ),
      "Looking something up failed.",
      () => {
        this.#reading = null;
      }
    );

    return true;
  }

  /** Waits for the look that is under way, if one is. */
  async whenRead(): Promise<void> {
    await this.#reading;
  }

  /** Looks one thing up, checks what was found, and keeps it for Bigfish. */
  async #look(
    reader: Reader,
    moderate: Moderate,
    id: number,
    topic: string
  ): Promise<void> {
    const startedAt = Date.now();
    // What looking cost is kept even if what follows the looking fails.
    let spend: Spend | null = null;

    try {
      const read = await reader(topic, AbortSignal.timeout(READ_LIMIT_MS));
      ({ spend } = read);

      const reading =
        read.reading === null ? null : await fitReading(read.reading, moderate);

      endRead(this.#sql, id, {
        error: null,
        ms: Date.now() - startedAt,
        ok: true,
        reading,
        spend,
      });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      console.warn(`Looking up "${topic}" failed: ${why}`);
      endRead(this.#sql, id, {
        error: why,
        ms: Date.now() - startedAt,
        ok: false,
        reading: null,
        spend: error instanceof TurnError ? error.spend : spend,
      });
    }
  }

  /**
   * Tells Bigfish, and viewers, how any look that is over went. It is told as
   * news, so the mind hears of it at its next turn. Nothing is told while a
   * heartbeat is running, which keeps its own copy of the news.
   */
  tellReads(at: number): boolean {
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);
    const over = this.#beating === null ? untoldReads(this.#sql) : [];

    if (world === null || loop === null || over.length === 0) {
      return false;
    }

    const news = over.map((looked) => newsOf(looked, at));
    const subjects = over.flatMap((looked) => looked.reading?.subjects ?? []);
    this.ctx.storage.transactionSync(() => {
      appendEvents(this.#sql, news);
      saveLoop(this.#sql, { ...loop, inbox: [...loop.inbox, ...news] });

      for (const looked of over) {
        markTold(this.#sql, looked.id, at);
      }

      // What Bigfish reads about is what Bigfish is taken to be curious about.
      saveInterests(
        this.#sql,
        feed(loadInterests(this.#sql), subjects, dayNumber(world.creature, at))
      );
    });
    this.#publish();

    return true;
  }

  /**
   * The app at X that Bigfish posts through, and the one name Bigfish may have
   * there, if the settings for them are all given. Null means Bigfish has no
   * name on X, and nothing here ever asks X for anything.
   */
  #x(): (XApp & XSettings) | null {
    const handle: string = this.env.X_HANDLE;

    const settings = readXSettings(
      this.env.X_CLIENT_ID,
      this.env.X_CLIENT_SECRET,
      handle
    );

    return settings === null ? null : { ...settings, ask: this.#xAsk };
  }

  /** Swaps how X is asked for things. Only tests do this. */
  useX(ask: Ask): void {
    this.#xAsk = ask;
  }

  /** Who Bigfish is signed in to X as, if X is set up and Bigfish is signed in. */
  #signedIn(): (XAccount & { since: number }) | null {
    const { account, tokens } = loadX(this.#sql);

    return this.#x() === null || tokens === null ? null : account;
  }

  /** Notes what went wrong when X was asked for something, and when. */
  #noteX(why: string): void {
    saveX(this.#sql, {
      ...loadX(this.#sql),
      trouble: { at: Date.now(), why },
    });
  }

  /**
   * Begins signing Bigfish in to X, on an admin's word. It answers with the
   * address to go to, in a browser that is signed in to X as Bigfish, to say
   * there that the app may post. X sends the browser back with a ticket
   * that only this could have made, which is good once and for a few
   * minutes.
   */
  async connectX(origin: string): Promise<XConnect> {
    const app = this.#x();

    if (app === null) {
      return { ok: false, why: "off" };
    }

    const state = randomWord();
    const verifier = randomWord();
    const redirect = `${origin}${X_CALLBACK}`;
    const challenge = await challengeFor(verifier);

    saveX(this.#sql, {
      ...loadX(this.#sql),
      signingIn: { redirect, state, until: Date.now() + SIGN_IN_MS, verifier },
    });

    return {
      ok: true,
      url: authorizeUrl({ challenge, clientId: app.clientId, redirect, state }),
    };
  }

  /**
   * Finishes a sign-in with what X sent the browser back with. A browser
   * coming back from X cannot show the admin secret, so the ticket stands in
   * for it: nothing is done for one that an admin's request did not just
   * make. The code is exchanged for tokens, X is asked whose they are, and
   * they are kept only if they are the one account Bigfish is to have. An
   * empty code means the person said no.
   */
  async finishX(state: string, code: string): Promise<XOutcome> {
    const app = this.#x();
    const kept = loadX(this.#sql);
    const { signingIn } = kept;

    if (
      app === null ||
      signingIn === null ||
      signingIn.state !== state ||
      signingIn.until < Date.now()
    ) {
      return "expired";
    }

    // The ticket is good once, however this goes.
    saveX(this.#sql, { ...kept, signingIn: null });

    if (code === "") {
      return "refused";
    }

    try {
      const tokens = await exchangeCode(
        app,
        { code, redirect: signingIn.redirect, verifier: signingIn.verifier },
        Date.now()
      );

      const account = await whoAmI(app.ask, tokens.access);

      if (!sameHandle(account.handle, app.handle)) {
        return "wrong";
      }

      saveX(this.#sql, {
        ...loadX(this.#sql),
        // Only what is written to Bigfish from now on is read, unless an
        // admin asks for a look back.
        account: { ...account, since: Date.now() },
        backTo: null,
        sinceId: null,
        tokens,
        trouble: null,
      });

      return "connected";
    } catch (error) {
      warn(`Signing in to X failed: ${whyOf(error)}`);

      return "failed";
    }
  }

  /**
   * Signs Bigfish out of X on an admin's word, and tells X that the tokens
   * are done with. Whatever X says to that, they are gone from here.
   */
  async disconnectX(): Promise<AdminPage | null> {
    const app = this.#x();
    const kept = loadX(this.#sql);

    saveX(this.#sql, {
      ...kept,
      account: null,
      backTo: null,
      signingIn: null,
      tokens: null,
      trouble: null,
    });

    if (app !== null && kept.tokens !== null) {
      try {
        await revokeToken(app, kept.tokens.refresh ?? kept.tokens.access);
      } catch (error) {
        warn(`X was not told that Bigfish has signed out: ${whyOf(error)}`);
      }
    }

    return this.readAdmin();
  }

  /**
   * Renews the sign-in to X. If X will not renew it, the sign-in is over,
   * and Bigfish stays signed out until an admin signs in again. If X could
   * not be reached, it is tried again the next time a token is wanted.
   */
  async #renew(app: XApp, refresh: string | null): Promise<string | null> {
    try {
      if (refresh === null) {
        throw new XError("X gave no way to renew the sign-in.", 401);
      }

      const tokens = await refreshTokens(app, refresh, Date.now());
      saveX(this.#sql, { ...loadX(this.#sql), tokens, trouble: null });

      return tokens.access;
    } catch (error) {
      const why = whyOf(error);
      const kept = loadX(this.#sql);

      saveX(
        this.#sql,
        isRefused(error)
          ? {
              ...kept,
              account: null,
              tokens: null,
              trouble: { at: Date.now(), why: `Signed out: ${why}` },
            }
          : { ...kept, trouble: { at: Date.now(), why } }
      );
      warn(`The sign-in to X could not be renewed: ${why}`);

      return null;
    }
  }

  /**
   * A token to show X, renewed first if it is about to run out. Null if
   * Bigfish is not signed in or the sign-in could not be renewed. Two things
   * that want one at the same moment share a renewal: X may take the old
   * token back as it hands over the new, and a second renewal with the old
   * one would then be turned away, and the sign-in lost.
   */
  async #xAccess(): Promise<string | null> {
    const app = this.#x();
    const { tokens } = loadX(this.#sql);

    if (app === null || tokens === null) {
      return null;
    }

    if (!needsRenewing(tokens, Date.now())) {
      return tokens.access;
    }

    this.#renewing ??= this.#renew(app, tokens.refresh);

    try {
      return await this.#renewing;
    } finally {
      this.#renewing = null;
    }
  }

  /**
   * Starts sending the next thing Bigfish wrote for X, if anything is
   * waiting, and returns without waiting for it. A post is marked as being
   * sent before X is asked, so that one cut short by a restart is never
   * sent a second time.
   */
  startPost(): boolean {
    const next = this.#posting === null ? nextPost(this.#sql) : null;

    if (next === null) {
      return false;
    }

    beginPost(this.#sql, next.id);
    this.#posting = settle(
      this.runFiber("post", () => this.#send(next)),
      "Sending a post to X failed.",
      () => {
        this.#posting = null;
      }
    );

    return true;
  }

  /**
   * Sends one post and notes what X calls it, or why it did not go. Nothing
   * goes out while Bigfish is paused or the day's money is spent.
   */
  async #send(next: Queued): Promise<void> {
    let post: string | null = null;
    let error: string | null = null;

    try {
      const access =
        this.#restUntil(Date.now()) === null ? await this.#xAccess() : null;

      if (access === null) {
        error = "Bigfish is not signed in to X, or is being kept in bed.";
      } else {
        post = await sendPost(this.#xAsk, access, {
          replyTo: next.mention,
          text: next.text,
        });
      }
    } catch (error_) {
      error = whyOf(error_);
      this.#noteX(error);
      warn(`A post could not be sent to X: ${error}`);
    }

    endPost(this.#sql, next.id, { error, post });
  }

  /** Waits for whatever is being asked of X, or looked at from it, if anything is. */
  async whenX(): Promise<void> {
    await Promise.all([this.#posting, this.#asking, this.#weighing]);
  }

  /**
   * Tells Bigfish, and viewers, what became of anything Bigfish wrote for X. It
   * is told as news, as what Bigfish reads is, and never while a heartbeat is
   * running.
   */
  tellPosts(at: number): boolean {
    const loop = loadLoop(this.#sql);
    const over = this.#beating === null ? untoldPosts(this.#sql) : [];

    if (loop === null || over.length === 0) {
      return false;
    }

    const news = over.map((sent) => newsOfPost(sent, at));
    this.ctx.storage.transactionSync(() => {
      appendEvents(this.#sql, news);
      saveLoop(this.#sql, { ...loop, inbox: [...loop.inbox, ...news] });

      for (const sent of over) {
        markPostTold(this.#sql, sent.id, at);
      }
    });
    this.#publish();

    return true;
  }

  /**
   * Has Bigfish read what was written to it on X in the hours before it was
   * signed in, on an admin's word. Nothing written before a sign-in is read
   * otherwise. It is asked for the next time X is asked anything, without
   * the quarter of an hour's wait, and is taken in as anything else is:
   * sifted, checked and judged, a few from each person and so many at once.
   */
  lookBackOnX(hours: number): LookBack {
    const me = this.#signedIn();

    if (me === null) {
      return { ok: false, why: "off" };
    }

    const from = lookBackFrom(me.since, hours);

    if (from === null) {
      return { ok: false, why: "hours" };
    }

    saveX(this.#sql, { ...loadX(this.#sql), askedAt: 0, backTo: from });

    return { from, ok: true, until: me.since };
  }

  /**
   * Starts asking X what has been written to Bigfish, if it is time to, and
   * returns without waiting for the answer. X charges for every post it
   * hands over, so it is asked only so often, for only so many at a time,
   * and not at all once a day's share has been read. Nothing is asked for
   * that there is nothing to look at it with, or while Bigfish is paused or
   * the day's money is spent.
   *
   * It goes by real time, which is given so that the tests can choose it.
   */
  checkMentions(real: number = Date.now()): boolean {
    const world = loadWorld(this.#sql);
    const me = this.#signedIn();
    const kept = loadX(this.#sql);

    if (
      world === null ||
      me === null ||
      this.#asking !== null ||
      real - kept.askedAt < MENTIONS_EVERY_MS ||
      this.#judgeFor(world.seed) === null ||
      this.#restUntil(real) !== null ||
      mentionsReadSince(this.#sql, spendingDayStart(real)) >=
        MENTIONS_READ_PER_DAY
    ) {
      return false;
    }

    // It has been asked now, whatever comes of the asking. A look back is
    // tried once: if it comes to nothing, an admin can ask for it again.
    saveX(this.#sql, { ...kept, askedAt: real, backTo: null });
    this.#asking = settle(
      this.runFiber("mentions", () => this.#ask(me, real, kept.backTo)),
      "Reading what was written to Bigfish on X failed.",
      () => {
        this.#asking = null;
      }
    );

    return true;
  }

  /**
   * Asks X what has been written to Bigfish since the last look, and takes it
   * in. Given a time to read back to, it asks instead for what was written
   * between then and the sign-in: the same number of posts, taken in the
   * same way, with where the usual reading has got to left as it was.
   */
  async #ask(
    me: XAccount & { since: number },
    real: number,
    backTo: number | null
  ): Promise<void> {
    try {
      const access = await this.#xAccess();
      const { sinceId } = loadX(this.#sql);

      const asked =
        backTo === null
          ? { sinceId, startAt: me.since }
          : { endAt: me.since, sinceId: null, startAt: backTo };

      const { newestId, posts } =
        access === null
          ? { newestId: null, posts: [] }
          : await readMentions(this.#xAsk, access, {
              ...asked,
              most: MENTIONS_ASKED,
              userId: me.id,
            });

      this.ctx.storage.transactionSync(() => {
        // X hands them over newest first. Whoever wrote first is looked at
        // first.
        for (const post of posts.toReversed()) {
          this.#takeIn(post, me, real);
        }

        // The newest thing read on a look back is older than the sign-in,
        // and is not where the usual reading goes on from.
        saveX(this.#sql, {
          ...loadX(this.#sql),
          sinceId: backTo === null ? (newestId ?? sinceId) : sinceId,
        });
      });
    } catch (error) {
      const why = whyOf(error);
      this.#noteX(why);
      warn(`What was written to Bigfish on X could not be read: ${why}`);
    }
  }

  /**
   * Writes down one post that names Bigfish: to be looked at, or let go at
   * the door. Someone who asks Bigfish to stop is never written to again, and
   * nobody has more than a few things taken in a day, however much they
   * write. What is let go is kept without its words.
   */
  #takeIn(post: Mentioned, me: XAccount, real: number): void {
    const sifted = sift(post, me);
    let why: Dropped | null = sifted.take ? null : sifted.why;

    if (sifted.take && isQuiet(this.#sql, sifted.author)) {
      why = "quiet";
    } else if (
      sifted.take &&
      (takenInFrom(this.#sql, sifted.author, spendingDayStart(real)) >=
        MENTIONS_PER_AUTHOR ||
        mentionsHeld(this.#sql) >= MENTIONS_WAITING)
    ) {
      why = "crowded";
    }

    if (why === "stop" && sifted.author !== null) {
      hush(this.#sql, sifted.author, real);
    }

    takeMention(this.#sql, {
      author: sifted.author,
      handle: sifted.take && why === null ? sifted.handle : null,
      id: post.id,
      realAt: real,
      text: sifted.take && why === null ? sifted.text : null,
      why,
    });
  }

  /**
   * Starts looking at the next thing written to Bigfish on X, if there is one
   * and something to look at it with, and returns without waiting.
   *
   * It goes by real time, which is given so that the tests can choose it.
   */
  startWeighing(real: number = Date.now()): boolean {
    const world = loadWorld(this.#sql);
    const judge = world === null ? null : this.#judgeFor(world.seed);

    if (
      world === null ||
      judge === null ||
      this.#weighing !== null ||
      this.#restUntil(real) !== null
    ) {
      return false;
    }

    const next = nextMention(this.#sql, real, MENTION_RETRY_MS);

    if (next === null) {
      return false;
    }

    beginWeighing(this.#sql, next.id);
    this.#mind ??= this.#createMind(world.seed);
    const { moderate } = this.#mind;
    this.#weighing = settle(
      this.runFiber("mention", () => this.#weigh(judge, moderate, next)),
      "Looking at what was written to Bigfish on X failed.",
      () => {
        this.#weighing = null;
      }
    );

    return true;
  }

  /**
   * Looks at one thing written to Bigfish, as a note in the letterbox is
   * looked at. The words and the name they came under are checked first,
   * with the check that Bigfish's own words get, which costs nothing. What
   * passes goes to the judge that looks at gifts, as a note from a visitor,
   * and only what the judge would have Bigfish keep is ever told to Bigfish.
   */
  async #weigh(
    judge: Judge,
    moderate: Moderate,
    mention: Mention
  ): Promise<void> {
    let spend: Spend | null = null;
    let why: Dropped | null = "unfit";
    let failed = false;

    try {
      if (await isFitToShow(moderate, `${mention.handle}: ${mention.text}`)) {
        const judging = await judge(
          {
            from: mention.handle,
            kind: "note",
            note: mention.text,
            picture: null,
          },
          AbortSignal.timeout(JUDGE_LIMIT_MS)
        );

        ({ spend } = judging);
        const { outcome } = judging.judged;
        why = outcome === "kept" ? null : outcome;
      }
    } catch (error) {
      failed = true;
      spend = error instanceof TurnError ? error.spend : spend;
      warn(
        `Looking at what was written to Bigfish on X failed: ${whyOf(error)}`
      );
    }

    endWeighing(this.#sql, mention.id, {
      attempts: MENTION_ATTEMPTS,
      failed,
      realAt: Date.now(),
      spend,
      why,
    });
  }

  /**
   * Tells Bigfish, and viewers, of anything written to Bigfish on X that has
   * been looked at and is fit to hear, and lets go of what has waited a day
   * for an answer. It is told as news, and never while a heartbeat is
   * running. Unlike a gift, it does not bring the mind's next turn forward:
   * what is written from far away can wait until Bigfish next looks up.
   *
   * What has waited too long is judged by real time, which is given so that
   * the tests can choose it.
   */
  tellMentions(at: number, real: number = Date.now()): boolean {
    lapseMentions(this.#sql, real - MENTION_WAITS_MS);

    const loop = loadLoop(this.#sql);
    const fresh = this.#beating === null ? untoldMentions(this.#sql) : [];

    if (loop === null || fresh.length === 0) {
      return false;
    }

    const news = fresh.map((mention) => newsOfMention(mention, at));
    this.ctx.storage.transactionSync(() => {
      appendEvents(this.#sql, news);
      saveLoop(this.#sql, { ...loop, inbox: [...loop.inbox, ...news] });

      for (const mention of fresh) {
        markMentionTold(this.#sql, mention.id, at);
      }
    });
    this.#publish();

    return true;
  }

  /**
   * What there is to do on X, for a Bigfish that is signed in: how much of
   * the day's writing is left, and who is waiting for an answer.
   */
  #xFor(observation: Observation): Observation["x"] {
    if (this.#signedIn() === null) {
      return null;
    }

    const written = writtenOn(this.#sql, observation.day);

    const readyAt =
      (written.postedAt ?? Number.NEGATIVE_INFINITY) + POST_REST_MS;

    return {
      postReadyInSeconds: Math.max(
        0,
        Math.ceil((readyAt - observation.at) / SECOND)
      ),
      postsLeft: Math.max(0, POSTS_PER_DAY - written.posts),
      repliesLeft: Math.max(0, REPLIES_PER_DAY - written.replies),
      waiting: waitingMentions(this.#sql).map(({ handle, text }) => ({
        from: handle,
        text,
      })),
    };
  }

  /** Why an answer cannot be given, as Bigfish is told it, or null if it can. */
  #unanswerable(to: string, replies: number): string | null {
    if (replies >= REPLIES_PER_DAY) {
      return "You have given all your answers for today.";
    }

    const name = tidyHandle(to) ?? "";

    return mentionFrom(this.#sql, name) === null
      ? `Nothing from @${name} is waiting for an answer.`
      : null;
  }

  /**
   * Why Bigfish cannot write for X just now, as Bigfish is told it, or null if
   * Bigfish can, or if the action is nothing to do with X. The world has
   * already said the words could go out. This says whether there is
   * anywhere for them to go: Bigfish is signed in, the day's share is not
   * used up, and an answer has something to answer.
   */
  #barred(action: Action, at: number, day: number): string | null {
    if (action.type !== "post" && action.type !== "reply") {
      return null;
    }

    if (this.#signedIn() === null) {
      return "Your phone cannot reach X just now.";
    }

    const written = writtenOn(this.#sql, day);

    if (action.type === "reply") {
      return this.#unanswerable(action.to, written.replies);
    }

    if (written.posts >= POSTS_PER_DAY) {
      return "You have written all your posts for today.";
    }

    const readyAt =
      (written.postedAt ?? Number.NEGATIVE_INFINITY) + POST_REST_MS;

    return readyAt > at
      ? `You wrote a post not long ago. Give it another ${describeSpan(readyAt - at)}.`
      : null;
  }

  /** Bigfish's name on X, for the admin page. */
  #xSeen(real: number, day: number): XSeen {
    const { account, trouble } = loadX(this.#sql);
    const written = writtenOn(this.#sql, day);

    return {
      account:
        account === null
          ? null
          : { handle: account.handle, since: account.since },
      handle: this.#x()?.handle ?? null,
      posts: written.posts,
      read: mentionsReadSince(this.#sql, spendingDayStart(real)),
      replies: written.replies,
      trouble,
      waiting: waitingMentions(this.#sql).length,
    };
  }

  /**
   * Starts on the thing Bigfish has set out to make, or looks in on the one
   * that is being made, and returns without waiting for either. Making takes
   * a minute or so, and the session doing it is written down, so a thing is
   * still collected if the server stops and starts in the middle of it.
   *
   * It goes by real time, which is given so that the tests can choose it.
   */
  tendMake(now: number = Date.now()): boolean {
    const world = loadWorld(this.#sql);
    const next = this.#making === null ? nextMake(this.#sql) : null;

    if (
      world === null ||
      next === null ||
      (next.status === "making" && now - this.#madeCheckedAt < MAKE_CHECK_MS)
    ) {
      return false;
    }

    const maker = this.#makerFor(world.seed);
    // It costs money, so nothing new is started once the day's is spent.
    const spent = next.status === "pending" && this.#restUntil(now) !== null;

    if (maker === null || spent) {
      endMake(this.#sql, next.id, {
        error: "There was nothing to make it with.",
        made: null,
        ms: 0,
        picture: null,
        spend: null,
      });

      return false;
    }

    this.#madeCheckedAt = now;
    this.#mind ??= this.#createMind(world.seed);
    const { moderate } = this.#mind;
    this.#making = settle(
      this.runFiber("make", () =>
        next.session === null
          ? this.#startOn(maker, next, now)
          : this.#lookIn(maker, moderate, {
              ms: now - (next.begun_real_at ?? now),
              next,
              session: next.session,
            })
      ),
      "Making something failed.",
      () => {
        this.#making = null;
      }
    );

    return true;
  }

  /** Waits for the start or the look in that is under way, if one is. */
  async whenMade(): Promise<void> {
    await this.#making;
  }

  /** Starts a session on one thing, and writes down which session it is. */
  async #startOn(maker: Maker, next: Making, now: number): Promise<void> {
    try {
      const session = await maker.begin(
        next.what,
        AbortSignal.timeout(MAKE_BEGIN_LIMIT_MS)
      );

      beginMake(this.#sql, next.id, session, now);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      console.warn(`Starting to make "${next.what}" failed: ${why}`);
      endMake(this.#sql, next.id, {
        error: why,
        made: null,
        ms: 0,
        picture: null,
        spend: null,
      });
    }
  }

  /**
   * Looks in on the session that is making a thing. One that is still going
   * is left to it, unless it has had as long as a thing is given. A look that
   * fails is tried again at the next one.
   */
  async #lookIn(
    maker: Maker,
    moderate: Moderate,
    going: { next: Making; session: string; ms: number }
  ): Promise<void> {
    const { ms, next, session } = going;

    if (ms > MAKE_LIMIT_MS) {
      const spend = await maker.stop(session);
      endMake(this.#sql, next.id, {
        error: "It took too long.",
        made: null,
        ms,
        picture: null,
        spend,
      });

      return;
    }

    let checked: Checked | null = null;

    try {
      checked = await maker.check(
        session,
        AbortSignal.timeout(MAKE_CHECK_LIMIT_MS)
      );
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      console.warn(`Looking in on "${next.what}" failed: ${why}`);
    }

    if (checked === null || checked.state === "going") {
      return;
    }

    // The session has gone by now, so whatever happens next, this is the end.
    let end = nothingMade(checked.why);

    try {
      end = await this.#keepMade(moderate, next.id, checked);
    } catch (error) {
      end.error = error instanceof Error ? error.message : String(error);
      console.warn(`Keeping "${next.what}" failed: ${end.error}`);
    }

    endMake(this.#sql, next.id, { ...end, ms, spend: checked.spend });
  }

  /**
   * Checks what a session made and keeps its picture. The words are checked
   * as Bigfish's own are, and the picture is read through, stripped to the
   * picture alone and checked as a visitor's is, before it is kept.
   */
  async #keepMade(
    moderate: Moderate,
    id: number,
    checked: Extract<Checked, { state: "over" }>
  ): Promise<Kept> {
    if (checked.made === null || checked.picture === null) {
      return nothingMade(checked.why);
    }

    const made = await fitMade(checked.made, moderate);
    const drawn = cleanDrawing(checked.picture);

    if (made === null || !drawn.ok) {
      return nothingMade(
        drawn.ok ? "Its name was not fit to show." : drawn.why
      );
    }

    const checks = this.#giftChecks();

    const fit =
      checks !== null &&
      (await isFitToShow(checks.picture, pictureUrl(drawn.bytes, MADE_TYPE)));

    if (!fit) {
      return nothingMade("Its picture was not fit to show.");
    }

    const key = madeKey(id);
    await this.env.PICTURES.put(key, drawn.bytes, {
      httpMetadata: { contentType: MADE_TYPE },
    });

    return {
      error: null,
      made,
      picture: { height: drawn.height, key, width: drawn.width },
    };
  }

  /**
   * Tells Bigfish, and viewers, how anything Bigfish set out to make came out.
   * Like what Bigfish reads, it is told as news, and never while a heartbeat
   * is running.
   */
  tellMakes(at: number): boolean {
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);
    const over = this.#beating === null ? untoldMakes(this.#sql) : [];

    if (world === null || loop === null || over.length === 0) {
      return false;
    }

    // The picture is drawn in a minute, but a thing takes Bigfish half an hour
    // to make, so nothing is said of it until the tools are down.
    const { activity } = world.creature;

    if (
      activity.kind === "making" &&
      activity.endsAt !== null &&
      activity.endsAt > at
    ) {
      return false;
    }

    const news = over.map((finished) => newsOfMake(finished, at));
    this.ctx.storage.transactionSync(() => {
      appendEvents(this.#sql, news);
      saveLoop(this.#sql, { ...loop, inbox: [...loop.inbox, ...news] });

      for (const finished of over) {
        markMakeTold(this.#sql, finished.id, at);
      }
    });
    this.#publish();

    return true;
  }

  /**
   * The secret the world seals with. It keeps its own, and makes one the
   * first time it is needed.
   */
  #seal(): string {
    let secret = loadSeal(this.#sql);

    if (secret === null) {
      secret = `${newVisitorId()}${newVisitorId()}`;
      saveSeal(this.#sql, secret);
    }

    return secret;
  }

  /** Who a request comes from, by its cookie. */
  async #visitor(
    cookie: string | null
  ): Promise<{ id: string; sealed: string | null }> {
    return await visitorOf(this.#seal(), cookie);
  }

  /**
   * The mark for where a request came from, on the real day of a moment.
   * The network is only ever held here, for as long as it takes to make the
   * mark, and the mark is all that is written down.
   */
  async #sourceOf(from: string | null, realAt: number): Promise<string | null> {
    return from === null
      ? null
      : await markOf(this.#seal(), from, spendingDayStart(realAt));
  }

  /**
   * How many more things may be left just now, by this visitor and from
   * where they are. It is none once the visitor's gift for the day has been
   * left or their tries are used up, and none once that is so of everyone
   * at their address together.
   */
  #mayLeave({ source, visitor }: Giver, realAt: number): number {
    const since = realAt - DAY_MS;

    const own = stillToLeave(
      triedBy(this.#sql, visitor, since),
      TRIES_PER_VISITOR,
      leftBy(this.#sql, visitor, since),
      GIFTS_PER_VISITOR
    );

    if (source === null) {
      return own;
    }

    const shared = stillToLeave(
      triedFrom(this.#sql, source),
      TRIES_PER_ADDRESS,
      leftFrom(this.#sql, source),
      GIFTS_PER_ADDRESS
    );

    return Math.min(own, shared);
  }

  /** Why nothing may be left just now, or null if something may. */
  #turnedAway(giver: Giver, realAt: number): GiftRefusal | null {
    if (this.#mayLeave(giver, realAt) === 0) {
      return "limit";
    }

    return unseenCount(this.#sql) >= GIFTS_WAITING ? "full" : null;
  }

  /**
   * Takes something a visitor wants to leave for Bigfish, if it passes every
   * check, and puts it in the letterbox. The answer comes with a cookie for
   * a visitor who had none.
   */
  async leaveGift(offer: Offer): Promise<{ answer: GiftAnswer } & Sealed> {
    const visitor = await this.#visitor(offer.cookie);

    return {
      answer: await this.#accept(visitor.id, offer),
      sealed: visitor.sealed,
    };
  }

  async #accept(visitor: string, offer: Offer): Promise<GiftAnswer> {
    const world = loadWorld(this.#sql);
    const checks = this.#giftChecks();

    if (
      world === null ||
      checks === null ||
      this.#judgeFor(world.seed) === null
    ) {
      return refuse("closed");
    }

    // The cheap reasons to say no come before anything is sent anywhere.
    const asked = Date.now();
    const asking = { source: await this.#sourceOf(offer.from, asked), visitor };
    const tidy = this.#turnedAway(asking, asked) ?? tidyOffer(offer);

    if (isRefusal(tidy)) {
      return refuse(tidy);
    }

    const [words, picture] = await Promise.all([
      isFitToShow(checks.words, `${tidy.name}\n${tidy.note ?? ""}`.trim()),
      tidy.bytes === null ||
        isFitToShow(checks.picture, pictureUrl(tidy.bytes)),
    ]);

    const id = crypto.randomUUID();

    // The mark is made again for the moment the gift is written down at, so
    // that the one kept is always the mark of the day the gift was left on.
    const realAt = Date.now();
    const giver = { source: await this.#sourceOf(offer.from, realAt), visitor };
    const stamp = { ...giver, at: this.#now(), id, kind: tidy.kind, realAt };

    // Others may have left things, or tried to, while this one was being
    // checked. Nothing is waited for between this and what is written down
    // below, a try that failed its check included, so of several things
    // sent at once no more get past it than may.
    const late = this.#turnedAway(giver, realAt);

    if (late !== null) {
      return refuse(late);
    }

    if (!words || !picture) {
      addRefused(this.#sql, stamp);

      return refuse("unfit");
    }

    // The gift is written down before its picture is put away, so that the
    // bucket never holds a picture that nothing here knows of.
    const key = tidy.bytes === null ? null : pictureKey(id);
    const place = LETTERBOX_PLACE;
    addGift(this.#sql, {
      ...stamp,
      name: tidy.name,
      note: tidy.note,
      picture: key,
      place,
    });

    if (tidy.bytes !== null && key !== null) {
      this.#storing += 1;

      try {
        await this.env.PICTURES.put(key, tidy.bytes, {
          httpMetadata: { contentType: PICTURE_TYPE },
        });
      } catch (error) {
        // A gift whose picture could not be put away was never left. It may
        // have been put away all the same, so it is deleted like any other.
        turnAway(this.#sql, id, stamp.at);
        await this.#clearPictures();

        throw error;
      } finally {
        this.#storing -= 1;
      }
    }

    this.#publish();

    return {
      gift: { fate: null, id, kind: tidy.kind, leftAt: stamp.realAt, place },
      ok: true,
    };
  }

  /**
   * Whether there is a gift Bigfish has looked at that the mind has yet to
   * hear of. The next one is not looked at until it has, so that each is
   * heard of on a turn of its own.
   */
  #giftUnheard(): boolean {
    const loop = loadLoop(this.#sql);

    return (
      untoldGifts(this.#sql).length > 0 ||
      (loop?.inbox.some((event) => isGiftNews(event)) ?? false)
    );
  }

  /**
   * Has Bigfish take whatever is in the letterbox out of it, if Bigfish is
   * beside it and awake, and starts looking at the next thing Bigfish has in
   * hand, if Bigfish is awake and has heard of the last. It returns without
   * waiting for the look, and says whether one was begun.
   */
  startJudging(at: number): boolean {
    const world = loadWorld(this.#sql);
    const judge = world === null ? null : this.#judgeFor(world.seed);

    // Looking costs money, so the letterbox is left as it is once the day's
    // is spent, and when there is nobody to do the looking.
    if (
      world === null ||
      judge === null ||
      this.#restUntil(Date.now()) !== null
    ) {
      return false;
    }

    // A gift is written down before its picture is put away, so for a moment
    // there is one in the letterbox whose picture is not in the bucket yet.
    // Taken out and looked at then, it would be found with no picture, and
    // lose one of its tries. So nothing is taken out until it is put away.
    if (this.#storing > 0) {
      return false;
    }

    // Where Bigfish has got to by now. The world is stored as the last
    // heartbeat left it, and Bigfish may have woken or walked home since, with
    // the heartbeat that would say so held up by this very look. At bedtime
    // Bigfish is on the way to bed, and the post waits until Bigfish is up.
    const { activity } = advanceWorld(world, at).world.creature;
    const up = isAwake(activity) && !isSleepTime(at);

    if (up && atLetterbox(activity) && emptyLetterbox(this.#sql, at) > 0) {
      this.#publish();
    }

    const found =
      up && this.#judging === null && !this.#giftUnheard()
        ? nextToLookAt(this.#sql, at, JUDGE_RETRY_MS)
        : null;

    if (found === null) {
      return false;
    }

    beginJudging(this.#sql, found.id, at);
    this.#mind ??= this.#createMind(world.seed);
    const { moderate } = this.#mind;
    this.#judging = settle(
      this.runFiber("gift", () => this.#open(judge, moderate, found)),
      "Looking at a gift failed.",
      () => {
        this.#judging = null;
      }
    );

    return true;
  }

  /** Waits for the gift that is being looked at, if one is. */
  async whenJudged(): Promise<void> {
    await this.#judging;
  }

  /** A gift's picture as the judge is shown it, or null for a note. */
  async #pictureOf(found: Found): Promise<string | null> {
    if (found.picture === null) {
      return null;
    }

    const kept = await this.env.PICTURES.get(found.picture);

    if (kept === null) {
      throw new Error("The picture has gone missing.");
    }

    return pictureUrl(new Uint8Array(await kept.arrayBuffer()));
  }

  /**
   * Looks at one gift and notes what becomes of it. A picture is only kept
   * for as long as its gift might be: once Bigfish lets one go, it is deleted.
   */
  async #open(judge: Judge, moderate: Moderate, found: Found): Promise<void> {
    const startedAt = Date.now();
    // What looking cost is kept even if what follows the looking fails.
    let spend: Spend | null = null;
    let judged: Judged | null = null;
    let why: string | null = null;

    try {
      const judging = await judge(
        {
          from: found.name,
          kind: found.kind,
          note: found.note,
          picture: await this.#pictureOf(found),
        },
        AbortSignal.timeout(JUDGE_LIMIT_MS)
      );

      ({ spend } = judging);
      judged = await fitJudged(judging.judged, moderate);
    } catch (error) {
      why = error instanceof Error ? error.message : String(error);
      console.warn(`Looking at a gift failed: ${why}`);
      spend = error instanceof TurnError ? error.spend : spend;
    }

    endJudging(this.#sql, found.id, {
      attempts: JUDGE_ATTEMPTS,
      error: why,
      judged,
      ms: Date.now() - startedAt,
      realAt: Date.now(),
      spend,
    });

    await this.#clearPictures();
  }

  /**
   * Deletes the picture of every gift that will never be shown: one Bigfish
   * let go of or lost, one that was turned away, one an admin took off the
   * island. A gift goes on knowing where its picture is until the picture
   * has gone, so one that could not be deleted is found here the next time
   * and tried again: whenever a gift has been looked at, and whenever the
   * world wakes.
   */
  async #clearPictures(): Promise<void> {
    await Promise.all(
      unshownPictures(this.#sql).map(async ({ id, picture }) => {
        try {
          await this.env.PICTURES.delete(picture);
          forgetPicture(this.#sql, id);
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error);
          warn(`A picture that is not to be kept could not be deleted: ${why}`);
        }
      })
    );
  }

  /**
   * Tells Bigfish, and viewers, what became of any gift that has been looked
   * at. Like what Bigfish reads, it is told as news, and never while a
   * heartbeat is running.
   */
  tellGifts(at: number): boolean {
    const loop = loadLoop(this.#sql);
    const over = this.#beating === null ? untoldGifts(this.#sql) : [];

    if (loop === null || over.length === 0) {
      return false;
    }

    const told = newsOfGifts(over, toldBefore(this.#sql), at);

    this.ctx.storage.transactionSync(() => {
      saveLoop(this.#sql, {
        ...loop,
        inbox: [...loop.inbox, ...told.map(({ news }) => news)],
        // The mind is due a turn at once, to hear of it. Whether it gets one
        // is the heartbeat's to say: a Bigfish in the middle of something is
        // left to finish it. A mind that is failing keeps to its own pace.
        nextBeatAt:
          loop.failures === 0 ? Math.min(loop.nextBeatAt, at) : loop.nextBeatAt,
      });

      for (const { id, news } of told) {
        markGiftTold(this.#sql, id, news);
      }
    });
    this.#publish();

    return true;
  }

  /** The latest things left for Bigfish, whatever became of them, for an admin. */
  listGifts(limit: number): AdminGifts {
    return {
      gifts: latestGifts(this.#sql, limit).map((row) => adminView(row)),
      total: giftCount(this.#sql),
    };
  }

  /**
   * Takes a gift off the island for good, on an admin's word. It goes from
   * the map and from what Bigfish has kept, the line that told of it goes from
   * the diary, and its picture is deleted. If Bigfish has not been told of it
   * yet, Bigfish never is. What Bigfish has already been told stays told.
   */
  async removeGift(id: string): Promise<GiftRemoval> {
    // Nothing may be looking at the gift, or telling of it, as it goes. What
    // follows the wait runs without a break, so nothing can begin after it.
    while (this.#beating !== null || this.#judging !== null) {
      // oxlint-disable-next-line no-await-in-loop -- waiting is the point.
      await Promise.all([this.#beating, this.#judging]);
    }

    const row = giftById(this.#sql, id);

    if (row === null) {
      return { ok: false, why: "unknown" };
    }

    // A try that was turned away at the door left nothing on the island.
    // Marked as removed, it would be taken for a gift that was left, and
    // count against what its visitor and their address may leave.
    if (wasTurnedAway(row)) {
      return { ok: false, why: "refused" };
    }

    const before = row.removed_at !== null;

    if (before && row.picture === null) {
      return { ok: false, why: "removed" };
    }

    const told = before ? [] : toldOfGift(this.#sql, id);

    if (!before) {
      const loop = loadLoop(this.#sql);
      this.ctx.storage.transactionSync(() => {
        removeGift(this.#sql, id, this.#now(), Date.now());

        if (loop !== null) {
          saveLoop(this.#sql, {
            ...loop,
            inbox: withoutNews(loop.inbox, told),
          });
        }
      });
      this.#publish();
    }

    // The picture goes last. By now nothing shows it, and the gift knows
    // where it is until it has gone, so asking again finishes a removal
    // that failed here.
    if (row.picture !== null) {
      await this.env.PICTURES.delete(row.picture);
      forgetPicture(this.#sql, id);
    }

    return { gift: adminView(row), lines: told.length, ok: true };
  }

  /** The checks on what visitors leave, or null if there is no key for them. */
  #giftChecks(): GiftChecks | null {
    if (this.#checks === undefined) {
      const client = this.#openai();

      if (client === null) {
        this.#checks = null;
      } else if (isDeepSeek(client)) {
        // DeepSeek has no moderation endpoint; its own safety check stands in.
        this.#checks = { picture: trustWords, words: trustWords };
      } else {
        this.#checks = {
          picture: createPictureModerator(client),
          words: createModerator(client),
        };
      }
    }

    return this.#checks;
  }

  /**
   * What looks at gifts: a model that can see, if the mind is on a model and
   * there is a known one for this too. Otherwise nothing does, and nothing
   * can be left.
   */
  #judgeFor(seed: number): Judge | null {
    if (this.#judge === undefined) {
      const client = this.#openai();
      const model: string = this.env.JUDGE_MODEL;
      const price = PRICES.get(model);
      const awake = PRICES.has(this.env.MIND_MODEL);
      this.#judge =
        client && price && awake
          ? createJudge({
              client,
              effort: JUDGE_EFFORT,
              log: warn,
              model,
              price,
              world: String(seed),
            })
          : null;
    }

    return this.#judge;
  }

  /** Swaps what looks at gifts for something else. Only tests do this. */
  useJudge(judge: Judge): void {
    this.#judge = judge;
  }

  /** Swaps the checks on gifts for others. Only tests do this. */
  useGiftChecks(checks: GiftChecks): void {
    this.#checks = checks;
  }

  /** What Bigfish has kept, and whether anything can be left at the moment. */
  readGifts(): Omit<GiftsPage, "siteKey"> | null {
    const world = loadWorld(this.#sql);

    if (world === null) {
      return null;
    }

    return {
      kept: keptGifts(this.#sql, KEPT_SHOWN).map((row) =>
        keptView(row, world.creature)
      ),
      open: this.#giftChecks() !== null && this.#judgeFor(world.seed) !== null,
      waiting: inLetterbox(this.#sql),
    };
  }

  /**
   * A visitor's own gifts, by their cookie, and how many more they may
   * leave, which goes by where they are asking from as well.
   */
  async readOwnGifts(
    cookie: string | null,
    from: string | null
  ): Promise<OwnGiftsPage> {
    const { id: visitor } = await this.#visitor(cookie);
    const realAt = Date.now();
    const source = await this.#sourceOf(from, realAt);

    return {
      gifts: giftsOf(this.#sql, visitor, OWN_SHOWN).map((row) => ownView(row)),
      left: this.#mayLeave({ source, visitor }, realAt),
    };
  }

  /**
   * Where a picture is, by its key in the bucket, if it is one Bigfish kept.
   * Null for anything else, so nothing is seen before it has been looked at.
   */
  giftPicture(id: string): string | null {
    return shownPicture(this.#sql, id);
  }

  /**
   * Starts a heartbeat as of the given moment, if one is due and none is
   * running, and returns without waiting for it. A turn on a model takes
   * seconds, and scheduled jobs run one at a time, so a heartbeat run inside
   * the schedule would hold every other job up.
   */
  startBeat(at: number): boolean {
    // No turn is given while memory is being gone over: the mind would start
    // its day with instructions that are about to change. Nor while a gift is
    // being looked at, which takes seconds: the turn waits to hear of it,
    // where it would otherwise hear of it a turn late.
    if (
      this.#beating !== null ||
      this.#sleeping !== null ||
      this.#judging !== null ||
      !this.#isDue(at)
    ) {
      return false;
    }

    // A fiber keeps this object awake until the heartbeat is done.
    this.#beating = settle(
      this.runFiber("heartbeat", () => this.beatAt(at)),
      "A heartbeat failed.",
      () => {
        this.#beating = null;
      }
    );

    return true;
  }

  /** Waits for the heartbeat that is running, if one is. */
  async whenIdle(): Promise<void> {
    await this.#beating;
  }

  /**
   * The day there is to go over at a moment, or null if there is none.
   *
   * In the last sleep of a day it is that day, once Bigfish is asleep. A
   * Bigfish that is still not in bed as that sleep ends has its day gone over
   * all the same. No turn is asked for in sleep time, so with no heartbeat
   * running the day's thoughts are all in.
   *
   * At any other time it is a day that was missed: one whose last sleep
   * went by while Bigfish was paused or out of money, or with nothing running
   * at all.
   */
  #dayDue(world: World, at: number): Due | null {
    if (!isLastSleep(at)) {
      const missed = missedDay(this.#sql, dayNumber(world.creature, at));

      return missed === null
        ? null
        : {
            day: missed,
            from: dayBeganAt(world.creature, missed),
            until: dayBeganAt(world.creature, missed + 1),
          };
    }

    const asleep = world.creature.activity.kind === "sleeping";

    const lastCall =
      this.#beating === null && nextDayAt(at) - at <= LAST_CALL_MS;

    return asleep || lastCall
      ? {
          day: dayNumber(world.creature, at),
          from: dayStartAt(at),
          until: at + 1,
        }
      : null;
  }

  /**
   * Starts going over a day, if one is due and has not been gone over, and
   * returns without waiting. It is the day that is ending, in the last of
   * its sleeps: the day's three other sleeps are only sleeps. Or it is a
   * day that was missed, once Bigfish is up again.
   */
  startSleep(at: number): boolean {
    const world = this.#sleeping === null ? loadWorld(this.#sql) : null;
    const due = world === null ? null : this.#dayDue(world, at);

    if (world === null || due === null) {
      return false;
    }

    const sleeper = this.#sleeperFor(world.seed);

    // It costs money, so it waits while Bigfish is paused, and once the day's
    // money is spent. A day that is missed so is gone over later.
    if (sleeper === null || this.#restUntil(Date.now()) !== null) {
      return false;
    }

    const start = {
      at,
      attempts: SLEEP_ATTEMPTS,
      realAt: Date.now(),
      retryAfterMs: SLEEP_RETRY_MS,
    };

    if (!beginSleep(this.#sql, due.day, start)) {
      return false;
    }

    this.#mind ??= this.#createMind(world.seed);
    const { moderate } = this.#mind;
    this.#sleeping = settle(
      this.runFiber("sleep", () => this.#goOver(sleeper, moderate, due)),
      "Going over the day failed.",
      () => {
        this.#sleeping = null;
      }
    );

    return true;
  }

  /** Waits for the going-over that is under way, if one is. */
  async whenRested(): Promise<void> {
    await this.#sleeping;
  }

  /**
   * Goes over one day: asks for what is worth keeping, checks it, and lets
   * the rules decide. Memory is copied first, and changed all at once.
   */
  async #goOver(
    sleeper: Sleeper,
    moderate: Moderate,
    { day, from, until }: Due
  ): Promise<void> {
    const startedAt = Date.now();
    const thoughts = thoughtsOn(this.#sql, day);
    const events = eventsBetween(this.#sql, from, until);
    const blank = { error: null, proposal: null, report: null, spend: null };

    if (thoughts.length === 0) {
      // A day with no thoughts in it leaves nothing to remember.
      endSleep(this.#sql, day, { ...blank, ms: 0, ok: true });

      return;
    }

    // What asking cost is kept even if what follows the asking fails.
    let spend: Spend | null = null;

    try {
      const diary = composeDay(thoughts, events);

      const slept = await sleeper(
        {
          day,
          diary,
          memory: loadMemory(this.#sql),
          questions: loadQuestions(this.#sql),
        },
        AbortSignal.timeout(SLEEP_LIMIT_MS)
      );

      ({ spend } = slept);
      const fit = await fitOnly(slept.proposal, moderate);
      this.ctx.storage.transactionSync(() => {
        const memory = loadMemory(this.#sql);
        snapshotMemory(this.#sql, day, Date.now(), memory);
        const { report, state } = consolidate(memory, fit.proposal, day);
        saveMemory(this.#sql, state);

        // What Bigfish wondered about is judged against Bigfish's own thoughts.
        const wondered = reflect(
          loadQuestions(this.#sql),
          fit.proposal.musing ?? NO_MUSING,
          day,
          thoughts.map((thought) => thought.text).join(" ")
        );

        saveQuestions(this.#sql, wondered.state);

        // What the day was about adds to what Bigfish is curious about, if the
        // day's own diary has the words for it.
        const subjects = takenFrom(fit.proposal.subjects ?? [], diary);
        saveInterests(this.#sql, feed(loadInterests(this.#sql), subjects, day));
        endSleep(this.#sql, day, {
          error: null,
          ms: Date.now() - startedAt,
          ok: true,
          proposal: fit.proposal,
          report: {
            ...report,
            subjects,
            verdicts: [...fit.unfit, ...report.verdicts],
            wondered: wondered.verdicts,
          },
          spend,
        });
      });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      console.warn(`Going over day ${day} failed: ${why}`);
      endSleep(this.#sql, day, {
        ...blank,
        error: why,
        ms: Date.now() - startedAt,
        ok: false,
        spend: error instanceof TurnError ? error.spend : spend,
      });
    }
  }

  /**
   * A client for the configured model API, or null if there is no key.
   * A DeepSeek key makes a client pointed at its Chat Completions endpoint;
   * otherwise the original OpenAI client is used.
   */
  #openai(): OpenAI | null {
    if (this.#client === undefined) {
      const deepKey: string | undefined = this.env.DEEPSEEK_API_KEY;
      const openKey: string | undefined = this.env.OPENAI_API_KEY;

      if (deepKey) {
        this.#client = deepSeekClient(
          OpenAI,
          deepKey,
          this.env.DEEPSEEK_BASE_URL
        );
      } else {
        this.#client = openKey
          ? new OpenAI({
              apiKey: openKey,
              maxRetries: 0,
              timeout: REQUEST_LIMIT_MS,
            })
          : null;
      }
    }

    return this.#client;
  }

  /** Swaps the client for OpenAI's API for another. Only tests do this. */
  useClient(client: OpenAI): void {
    this.#client = client;
  }

  /**
   * What goes over each day: a model, if the mind is on one and there is a
   * known model for this too. Otherwise nothing does, and nothing is kept.
   */
  #sleeperFor(seed: number): Sleeper | null {
    if (this.#sleeper === undefined) {
      const client = this.#openai();
      const model: string = this.env.SLEEP_MODEL;
      const price = PRICES.get(model);
      const awake = PRICES.has(this.env.MIND_MODEL);
      this.#sleeper =
        client && price && awake
          ? createSleeper({
              client,
              effort: SLEEP_EFFORT,
              log: warn,
              model,
              price,
              world: String(seed),
            })
          : null;
    }

    return this.#sleeper;
  }

  /**
   * What looks things up: a model that can search the web, if the mind is on
   * a model and there is a known one for this too. Otherwise nothing does.
   */
  #readerFor(seed: number): Reader | null {
    if (this.#reader === undefined) {
      const client = this.#openai();
      const model: string = this.env.READER_MODEL;
      const price = PRICES.get(model);
      const awake = PRICES.has(this.env.MIND_MODEL);
      this.#reader =
        client && price && awake
          ? createReader({
              client,
              effort: READER_EFFORT,
              log: warn,
              model,
              price,
              world: String(seed),
            })
          : null;
    }

    return this.#reader;
  }

  /** Swaps what looks things up for something else. Only tests do this. */
  useReader(reader: Reader): void {
    this.#reader = reader;
  }

  /**
   * What makes things: a model with a small computer to itself, or on an API
   * without one, a model that describes flat shapes drawn here. If the mind
   * is on an unknown model, nothing does.
   */
  #makerFor(seed: number): Maker | null {
    if (this.#maker === undefined) {
      const client = this.#openai();
      const model: string = this.env.MAKER_MODEL;
      const price = PRICES.get(model);
      const awake = PRICES.has(this.env.MIND_MODEL);

      const options =
        client && price && awake
          ? {
              client,
              effort: MAKER_EFFORT,
              log: warn,
              model,
              price,
              world: String(seed),
            }
          : null;

      // DeepSeek has no hosted code sandbox, so its picture is drawn here
      // from the flat pieces it describes instead.
      if (options === null) {
        this.#maker = null;
      } else if (isDeepSeek(options.client)) {
        this.#maker = createChatMaker(options);
      } else {
        this.#maker = createMaker(options);
      }
    }

    return this.#maker;
  }

  /** Swaps what makes things for something else. Only tests do this. */
  useMaker(maker: Maker): void {
    this.#maker = maker;
  }

  /** The latest things Bigfish has made, newest first, and how many in all. */
  readGallery(): GalleryPage | null {
    const world = loadWorld(this.#sql);

    return world === null
      ? null
      : {
          things: madeThings(this.#sql, MADE_SHOWN).map((row) =>
            madeView(row, world.creature)
          ),
          total: madeCount(this.#sql),
        };
  }

  /**
   * Where the picture of a made thing is, by its key in the bucket. Null for
   * anything that is not finished and told of.
   */
  madePicture(id: number): string | null {
    return shownMade(this.#sql, id);
  }

  /** Swaps what goes over each day for something else. Only tests do this. */
  useSleeper(sleeper: Sleeper): void {
    this.#sleeper = sleeper;
  }

  /**
   * A heartbeat cut short by a restart needs nothing done here. Each step of
   * it was saved as it happened, and the next tick picks the turn up.
   */
  // oxlint-disable-next-line class-methods-use-this -- overrides an Agent hook.
  override async onFiberRecovered(): Promise<void> {
    await Promise.resolve();
  }

  /**
   * The mind Bigfish runs on: a session on a model if there is a key and a
   * known model to use it with, and the scripted stand-in if not.
   */
  #createMind(seed: number): Mind {
    const client = this.#openai();
    const model: string = this.env.MIND_MODEL;
    const price = PRICES.get(model);

    if (!client || !price) {
      const why = client
        ? `no price is known for the model "${model}"`
        : "no API key is set";

      console.warn(`Bigfish is running on the stand-in mind: ${why}.`);

      return createWanderer(seed);
    }

    const growth = () => {
      const { skills, traits } = loadMemory(this.#sql);

      return {
        skills: skills.map((note) => note.text),
        traits: traits.map((note) => note.text),
        views: settledOf(loadQuestions(this.#sql)).map((question) =>
          `${question.text} ${question.view ?? ""}`.trim()
        ),
      };
    };

    const abilities = () => ({ x: this.#signedIn()?.handle ?? null });

    if (isDeepSeek(client)) {
      console.log(`Bigfish is thinking on ${model} through DeepSeek.`);

      return createChatMind({
        client,
        effort: MIND_EFFORT,
        growth,
        abilities,
        memory: {
          load: () => loadChatState(this.#sql),
          save: (state) => {
            saveChatState(this.#sql, state);
          },
        },
        model,
        moderate: () => Promise.resolve(true),
        price,
      });
    }

    return createSessionMind({
      client,
      effort: MIND_EFFORT,
      // What Bigfish has become and worked out goes into the instructions.
      growth,
      // A Bigfish signed in to X is offered what is done there, under the name
      // it is signed in as.
      abilities,
      memory: {
        load: () => loadMind(this.#sql),
        save: (state) => {
          saveMind(this.#sql, state);
        },
      },
      model,
      moderate: createModerator(client),
      price,
      // Tells this world's sessions from any other world's on the same key.
      world: String(seed),
    });
  }

  /** Swaps the mind for another one. Only tests do this. */
  useMind(mind: Mind): void {
    this.#mind = mind;
  }

  #isDue(at: number): boolean {
    const loop = loadLoop(this.#sql);

    return loop !== null && at >= loop.nextBeatAt;
  }

  /** Runs a heartbeat as of the given moment, if one is due by then. */
  async beatAt(at: number): Promise<void> {
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);

    if (world === null || loop === null || at < loop.nextBeatAt) {
      return;
    }

    this.#mind ??= this.#createMind(world.seed);
    const realAt = Date.now();

    // Each step of the heartbeat is saved whole, then shown to viewers, so
    // that a restart part-way through a turn loses nothing and repeats
    // nothing.
    const save = (step: Step): void => {
      this.ctx.storage.transactionSync(() => {
        saveWorld(this.#sql, step.world);
        saveLoop(this.#sql, step.loop);
        appendEvents(this.#sql, step.events);

        if (step.done !== null) {
          recordAction(this.#sql, step.done);
          this.#queueLook(step);
          this.#queueMake(step);
          this.#queuePost(step);
        }

        if (step.turn !== null) {
          logTurn(this.#sql, step.turn, { ms: Date.now() - realAt, realAt });
          this.#keepThought(step);
        }

        for (const settled of step.settled) {
          settleTurn(this.#sql, settled);
        }
      });

      // The turn log is only kept here, so a failure is put where the
      // platform's own logs will have it too.
      if (step.turn !== null && !step.turn.ok) {
        console.warn(
          `Turn ${step.turn.heartbeat} failed: ${step.turn.error ?? "no reason given"}`
        );
      }

      this.#publish();
    };

    await beat(world, loop, this.#mind, at, {
      barred: (action, when) =>
        this.#barred(action, when, dayNumber(world.creature, when)),
      progress: {
        resultOf: (callId) => findAction(this.#sql, callId),
        save,
      },
      // Whatever comes to mind is held a little more firmly for it.
      remember: (observation) => {
        const memory = loadMemory(this.#sql);
        const found = remember(memory, observation);

        if (found.state !== memory) {
          saveMemory(this.#sql, found.state);
        }

        // A question of Bigfish's own may come back to mind as well.
        const questions = loadQuestions(this.#sql);
        const wondering = wonder(questions, observation);

        if (wondering.state !== questions) {
          saveQuestions(this.#sql, wondering.state);
        }

        const interests = loadInterests(this.#sql);

        return {
          ...found.remembered,
          ...wondering.remembered,
          curious: keenest(interests, observation.day, CURIOUS_SHOWN),
          lasting: lastingOf(interests, observation.day, LASTING_SHOWN),
          made: madeTitles(this.#sql, MADE_RECALLED),
          madeToday: thingMadeOn(this.#sql, observation.day),
          x: this.#xFor(observation),
        };
      },
      restUntil: this.#restUntil(realAt),
      signal: AbortSignal.timeout(TURN_LIMIT_MS),
    });
  }

  /** Puts what Bigfish sat down to look up in the queue for the reader. */
  #queueLook(step: Step): void {
    const { done } = step;

    if (done === null || done.action.type !== "browse" || !done.result.ok) {
      return;
    }

    queueRead(this.#sql, {
      at: done.at,
      callId: done.callId,
      day: dayNumber(step.world.creature, done.at),
      realAt: Date.now(),
      topic: done.action.topic,
    });
  }

  /** Puts what Bigfish stood at the workbench to make in the queue for the maker. */
  #queueMake(step: Step): void {
    const { done } = step;

    if (done === null || done.action.type !== "make" || !done.result.ok) {
      return;
    }

    queueMake(this.#sql, {
      at: done.at,
      callId: done.callId,
      day: dayNumber(step.world.creature, done.at),
      realAt: Date.now(),
      what: done.action.what,
    });
  }

  /**
   * Puts what Bigfish sat down to write for X in the queue to be sent, as the
   * words would go out. An answer is queued with what it answers, which is
   * then answered: each thing written to Bigfish gets one answer at most,
   * whether or not it goes out.
   */
  #queuePost(step: Step): void {
    const { done } = step;

    if (
      done === null ||
      !done.result.ok ||
      (done.action.type !== "post" && done.action.type !== "reply")
    ) {
      return;
    }

    const written = tidyPost(done.action.text);

    const answers =
      done.action.type === "reply"
        ? mentionFrom(this.#sql, tidyHandle(done.action.to) ?? "")
        : null;

    // An answer with nothing to answer is never sent as a post of its own.
    if (done.action.type === "post" || answers !== null) {
      queuePost(this.#sql, {
        answers,
        at: done.at,
        callId: done.callId,
        day: dayNumber(step.world.creature, done.at),
        realAt: Date.now(),
        text: written.ok ? written.text : done.action.text.trim(),
      });
    }
  }

  /** Writes the thought a turn ended with, if it had one, into the diary. */
  #keepThought(step: Step): void {
    const { turn } = step;

    if (turn === null || turn.thought === null) {
      return;
    }

    const { creature } = step.world;
    logThought(this.#sql, {
      accepted: turn.accepted === null ? null : Number(turn.accepted),
      action: turn.action,
      at: turn.at,
      day: dayNumber(creature, turn.at),
      energy: energyOf(creature),
      heartbeat: turn.heartbeat,
      mood: moodOf(creature),
      // Out at a landmark, that is where the thought was had.
      place: creature.activity.landmark ?? creature.activity.placeId,
      text: turn.thought,
    });
  }

  /**
   * One day of the diary, for its page: today's, unless another is asked
   * for. Null if there is no such day.
   */
  readDiary(day: number | null): DiaryPage | null {
    const world = loadWorld(this.#sql);

    if (world === null) {
      return null;
    }

    const today = dayNumber(world.creature, this.#now());
    const wanted = day ?? today;

    if (wanted < 1 || wanted > today) {
      return null;
    }

    return {
      day: wanted,
      entries: diaryOf(
        thoughtsOn(this.#sql, wanted),
        eventsBetween(
          this.#sql,
          dayBeganAt(world.creature, wanted),
          dayBeganAt(world.creature, wanted + 1)
        )
      ),
      today,
    };
  }

  /** Who Bigfish is: the persona, and what Bigfish has added to it. */
  readBrain(): BrainPage {
    const { skills, traits } = loadMemory(this.#sql);
    const questions = loadQuestions(this.#sql);

    const passing = questions.questions
      .filter((question) => question.stage === "passing")
      .toSorted((one, other) => other.lastOn - one.lastOn);

    // Before there is a world there is nothing to be curious about either.
    const world = loadWorld(this.#sql);
    const today = world === null ? 0 : dayNumber(world.creature, this.#now());
    const interests = loadInterests(this.#sql);

    return {
      curious: keenest(interests, today, CURIOUS_LISTED).map((subject) => ({
        lasting: interests.some(
          (interest) => interest.subject === subject && isLasting(interest)
        ),
        subject,
      })),
      persona: PERSONA,
      skills: skills.map(({ madeOn, text }) => ({ madeOn, text })),
      traits: traits.map(({ madeOn, text }) => ({ madeOn, text })),
      views: settledOf(questions).map((question) => ({
        about: question.text,
        heldSince: question.viewOn ?? question.askedOn,
        text: question.view ?? "",
      })),
      // The ones furthest along first: with a view, then carried, then new.
      wonders: [
        ...carriedOf(questions).toSorted(
          (one, other) =>
            Number(other.stage === "leaning") - Number(one.stage === "leaning")
        ),
        ...passing,
      ].flatMap(({ askedOn, stage, text, view }) =>
        stage === "settled" ? [] : [{ askedOn, stage, text, view }]
      ),
    };
  }

  /** What Bigfish remembers, with how firmly each memory is held today. */
  readMemories(): MemoriesPage | null {
    const world = loadWorld(this.#sql);

    if (world === null) {
      return null;
    }

    const today = dayNumber(world.creature, this.#now());

    const memories = loadMemory(this.#sql).memories.map((memory) => ({
      id: memory.id,
      madeOn: memory.madeOn,
      recalls: memory.recalls,
      strength: strengthOn(memory, today),
      text: memory.text,
      tier: memory.tier,
    }));

    return {
      memories: memories.toSorted(
        (first, second) => second.strength - first.strength
      ),
      slots: SLOTS,
      today,
    };
  }

  /**
   * Removes turns from the log once they are a week old, the first time it
   * is asked on each real day. What they cost stays on record. It answers
   * with how many went. The day before's gifts forget where they were sent
   * from then too, as nothing is counted by that any more.
   */
  prune(real: number = Date.now()): number {
    const today = spendingDayStart(real);

    if (this.#prunedOn === today) {
      return 0;
    }

    this.#prunedOn = today;
    forgetSources(this.#sql, today);
    // What strangers wrote to Bigfish on X is not kept for ever either.
    forgetMentions(this.#sql, today - MENTIONS_KEPT_DAYS * REAL_DAY_MS);

    return pruneTurns(this.#sql, today - TURN_LOG_DAYS * REAL_DAY_MS);
  }

  /**
   * Changes how the island runs, as an admin asks: how fast the clock goes,
   * and the most a day may cost. The clock keeps the time it had reached
   * when the speed changes, so nothing leaps ahead or waits for real time
   * to catch up.
   */
  async configure(asked: SettingsAsked): Promise<Configured> {
    await this.#beating;

    const change = changeSettings(this.#kept(), asked);

    if (!change.ok) {
      return change;
    }

    const before = this.#clockScale;
    const real = Date.now();

    this.ctx.storage.transactionSync(() => {
      saveSettings(this.#sql, change.settings);
    });

    // The anchor is made afresh, from the time the old clock had reached, so
    // that the island carries on from where it was rather than jumping.
    this.#anchor = anchorFor(this.#clock(real), this.#clockScale, real);
    saveClock(this.#sql, this.#anchor);

    if (this.#clockScale !== before) {
      await this.#retune();
    }

    this.#publish();

    return { ok: true, page: this.readAdmin() };
  }

  /** Sets the tick going at the pace the current clock needs. */
  async #retune(): Promise<void> {
    const seconds = this.#clockScale > 1 ? FAST_TICK_SECONDS : TICK_SECONDS;
    const schedules = await this.listSchedules({ type: "interval" });

    const stale = schedules.filter(
      (schedule) =>
        schedule.callback === "tick" &&
        schedule.type === "interval" &&
        schedule.intervalSeconds !== seconds
    );

    await Promise.all(
      stale.map((schedule) => this.cancelSchedule(schedule.id))
    );
    await this.scheduleEvery(seconds, "tick");
  }

  /**
   * Pauses Bigfish: nothing that costs money is started, and Bigfish finishes
   * what Bigfish is doing, goes home and sleeps until resumed.
   */
  pause(): AdminPage | null {
    setPaused(this.#sql, Date.now());

    return this.readAdmin();
  }

  /**
   * Resumes Bigfish, and wakes a Bigfish who was sent to bed: at once, unless
   * it is one of the day's times for sleep, when Bigfish wakes at the end of
   * it. One whose money is spent stays in bed until the first waking after
   * the spending day ends, as it would have had it never been paused.
   *
   * It goes by real time, which is given so that the tests can choose it.
   */
  async resume(real: number = Date.now()): Promise<AdminPage | null> {
    // A heartbeat that is running holds the world as it was when it began.
    await this.#beating;
    clearPaused(this.#sql);
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);

    if (
      world !== null &&
      loop !== null &&
      world.creature.activity.kind === "sleeping"
    ) {
      const at = readClock(this.#clock(real), real);
      // The pause's month in bed is cut short either way. With the day's
      // money spent it is cut to when that sleep would have ended.
      const roused = rouse(world, at, this.#spentUntil(real) ?? at);
      const { activity } = roused.world.creature;
      this.ctx.storage.transactionSync(() => {
        saveWorld(this.#sql, roused.world);
        appendEvents(this.#sql, roused.events);
        saveLoop(this.#sql, {
          ...loop,
          inbox: [...loop.inbox, ...roused.events],
          nextBeatAt:
            activity.kind === "sleeping" ? (activity.endsAt ?? at) : at,
        });
      });
      this.#publish();
    }

    return this.readAdmin();
  }

  /**
   * Makes something happen on the island, in an admin's words. It is told
   * to Bigfish as news and shown to viewers, so it is checked as anything
   * else that is shown is, wherever there is something to check it with.
   */
  async placeEvent(text: string): Promise<HappeningAnswer> {
    const tidied = tidyHappening(text);

    if (!tidied.ok) {
      return tidied;
    }

    const { line } = tidied;
    const checks = this.#giftChecks();

    if (checks !== null && !(await isFitToShow(checks.words, line))) {
      return { ok: false, why: "unfit" };
    }

    await this.#beating;
    const loop = loadLoop(this.#sql);

    if (loop === null) {
      return { ok: false, why: "empty" };
    }

    const news = happening(line, this.#now());
    this.ctx.storage.transactionSync(() => {
      appendEvents(this.#sql, [news]);
      saveLoop(this.#sql, { ...loop, inbox: [...loop.inbox, news] });
    });
    this.#publish();

    return { ok: true, text: line };
  }

  /**
   * What sends word to whoever looks after Bigfish, or null if there is
   * nowhere set to send it.
   */
  #tellerNow(): Teller | null {
    return this.#teller ?? tellerFor(this.env.ALERT_WEBHOOK_URL, fetch);
  }

  /** Swaps what sends word of trouble for something else. Only tests do this. */
  useTeller(teller: Teller): void {
    this.#teller = teller;
  }

  /**
   * How the world is, for the watch. Null until there is a world, and while
   * Bigfish is paused: a paused Bigfish is as its keeper left it, and is not
   * watched until it is let up.
   */
  #vitals(real: number): Vitals | null {
    const loop = loadLoop(this.#sql);

    if (loop === null || pausedSince(this.#sql) !== null) {
      return null;
    }

    const at = readClock(this.#clock(real), real);
    const [failed = null] = latestTurns(this.#sql, 1, "failed");

    return {
      budget: this.#budget,
      error: failed?.error ?? null,
      failures: loop.failures,
      // The loop keeps the island's time, and the watch keeps real time.
      overdueMs: Math.max(0, at - loop.nextBeatAt) / this.#clockScale,
      spent: this.#spentUntil(real) !== null,
    };
  }

  /** Sends word if how the world is has changed since word was last sent. */
  async #lookOver(real: number): Promise<void> {
    const vitals = this.#vitals(real);
    const teller = this.#tellerNow();

    if (vitals === null || teller === null) {
      return;
    }

    const trouble = troubleOf(vitals);

    if (trouble === toldOf(this.#sql)) {
      return;
    }

    const sent = await teller(
      trouble === null ? WELL : describeTrouble(trouble, vitals)
    );

    // Word that did not get through is sent again at the next look.
    if (sent) {
      saveTold(this.#sql, trouble, real);
    }
  }

  /**
   * Looks the world over, and sends word to whoever looks after Bigfish if
   * something has gone wrong since the last look, or has come right. The
   * Worker's cron asks for this every few minutes. It is not part of the
   * loop, so that a loop that has stopped is still looked at.
   *
   * It goes by real time, which is given so that the tests can choose it.
   */
  async watch(real: number = Date.now()): Promise<void> {
    if (this.#watching !== null) {
      await this.#watching;

      return;
    }

    this.#watching = this.#lookOver(real);

    try {
      await this.#watching;
    } finally {
      this.#watching = null;
    }
  }

  /**
   * Sends a line to wherever word of trouble goes, so that an admin can see
   * that it gets there before the day it is needed.
   */
  async testAlert(): Promise<TestTold> {
    const teller = this.#tellerNow();

    if (teller === null) {
      return { ok: false, why: "off" };
    }

    return (await teller(TEST_LINE))
      ? { ok: true }
      : { ok: false, why: "unsent" };
  }

  /** What the watch makes of the world now, for the admin page. */
  #watchSeen(real: number): AdminPage["watch"] {
    const vitals = this.#vitals(real);
    const trouble = vitals === null ? null : troubleOf(vitals);

    return {
      tells: this.#tellerNow() !== null,
      trouble:
        vitals === null || trouble === null
          ? null
          : describeTrouble(trouble, vitals),
    };
  }

  /** What is under way beside the world itself. */
  #busy(): Busy[] {
    const under: [Busy, Promise<void> | null][] = [
      ["heartbeat", this.#beating],
      ["sleep", this.#sleeping],
      ["read", this.#reading],
      ["gift", this.#judging],
      ["make", this.#making],
      ["post", this.#posting],
      ["mentions", this.#asking ?? this.#weighing],
    ];

    return under.flatMap(([name, work]) => (work === null ? [] : [name]));
  }

  /** How the loop is doing, for the admin page. */
  #loopSeen(loop: LoopState): AdminPage["loop"] {
    const [lastTurn = null] = latestTurns(this.#sql, 1, "any");

    return {
      busy: this.#busy(),
      cachedShare:
        loop.cache.input > 0 ? loop.cache.cached / loop.cache.input : null,
      failed: latestTurns(this.#sql, FAILURES_SHOWN, "failed"),
      failures: loop.failures,
      lastTurn,
      nextBeatAt: loop.nextBeatAt,
      pending:
        loop.pending === null
          ? null
          : {
              attempts: loop.pending.attempts,
              heartbeat: loop.pending.heartbeat,
            },
      standIn: this.#openai() === null || !PRICES.has(this.env.MIND_MODEL),
      tickedAt: this.#tickedAt,
      turns: loop.turns,
    };
  }

  /** What has been spent, for the admin page. */
  #moneySeen(real: number): AdminPage["money"] {
    const today = spendingDayStart(real);
    const since = today - (SPEND_DAYS_SHOWN - 1) * REAL_DAY_MS;

    return {
      budget: this.#budget,
      dayEndsAt: today + REAL_DAY_MS,
      days: spendDays(spendSince(this.#sql, since)),
      ever: spentEver(this.#sql),
      spent: this.#spentUntil(real) !== null,
      spentToday: spentSince(this.#sql, today),
    };
  }

  /** Everything the admin page shows. Null until there is a world. */
  readAdmin(): AdminPage | null {
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);

    if (world === null || loop === null) {
      return null;
    }

    const real = Date.now();
    const at = readClock(this.#clock(real), real);
    const paused = pausedSince(this.#sql);
    const mind = loadMind(this.#sql);
    const making = nextMake(this.#sql);

    return {
      island: {
        at,
        clockScale: this.#clockScale,
        day: dayNumber(world.creature, at),
        doing: describeDoing(world.creature.activity),
      },
      loop: this.#loopSeen(loop),
      models: {
        judge: this.env.JUDGE_MODEL,
        maker: this.env.MAKER_MODEL,
        mind: this.env.MIND_MODEL,
        reader: this.env.READER_MODEL,
        sleep: this.env.SLEEP_MODEL,
      },
      money: this.#moneySeen(real),
      now: real,
      paused: paused === null ? null : { since: paused },
      running: {
        budget: this.#budget,
        clockScale: this.#clockScale,
        defaults: {
          budget: readBudget(this.env.DAILY_BUDGET_DOLLARS),
          clockScale: configScaleOf(this.env.CLOCK_SCALE),
        },
      },
      sessions: {
        making:
          making === null || making.session === null
            ? null
            : { id: making.session, what: making.what },
        mind:
          mind === null || mind.sessionId === null
            ? null
            : { day: mind.day, id: mind.sessionId, stale: mind.stale },
      },
      watch: this.#watchSeen(real),
      x: this.#xSeen(real, dayNumber(world.creature, at)),
    };
  }

  /** Sends viewers the current state of the world. */
  #publish(): void {
    const world = loadWorld(this.#sql);
    const loop = loadLoop(this.#sql);

    if (world === null || loop === null) {
      return;
    }

    this.setState({
      clockScale: this.#clockScale,
      creature: world.creature,
      events: recentEvents(this.#sql, VIEWER_EVENTS),
      gifts: giftsOnMap(this.#sql, GIFTS_SHOWN),
      said: world.said,
      seed: world.seed,
      thought: loop.thought,
    });
  }
}
