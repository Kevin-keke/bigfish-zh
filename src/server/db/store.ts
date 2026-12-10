import type { ActionResult } from "../../world/actions.ts";
import { NOTHING_FOUND } from "../../world/world.ts";
import type { World, WorldEvent, WorldEventKind } from "../../world/world.ts";
import type { ClockAnchor } from "../clock-anchor.ts";
import type { Thought } from "../diary.ts";
import { withoutRepeats } from "../diary.ts";
import type { Done, LoopState, TurnRecord } from "../heartbeat.ts";
import { createLoop } from "../heartbeat.ts";
import type { Reading } from "../jobs/reader.ts";
import type { Interest } from "../memory/interests.ts";
import type { MemoryState, Proposal, Report } from "../memory/memory.ts";
import { emptyMemory } from "../memory/memory.ts";
import type { QuestionState } from "../memory/questions.ts";
import { emptyQuestions } from "../memory/questions.ts";
import type { Settled, Spend } from "../mind/mind.ts";
import type { SessionState } from "../mind/session-mind.ts";
import type { Settings } from "../settings.ts";
import { NO_SETTINGS } from "../settings.ts";
import type { XState } from "../x.ts";
import { NO_X } from "../x.ts";

/**
 * Bigfish's tables in the Durable Object's SQLite database. The Agents SDK
 * keeps its own tables alongside, all prefixed `cf_agents_`.
 */

/**
 * Each entry runs once, in order, and is never edited afterwards. To change
 * the schema, add a new entry to the end.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE world (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  CREATE TABLE loop (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL
  );
  CREATE INDEX events_at ON events (at);
  `,
  `
  CREATE TABLE clock (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    heartbeat INTEGER NOT NULL,
    at INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    ms INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    error TEXT,
    action TEXT,
    accepted INTEGER,
    model TEXT,
    input_tokens INTEGER NOT NULL,
    cached_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    reasoning_tokens INTEGER NOT NULL,
    dollars REAL NOT NULL
  );
  CREATE INDEX turns_real_at ON turns (real_at);
  `,
  `
  CREATE TABLE actions (
    call_id TEXT PRIMARY KEY,
    heartbeat INTEGER NOT NULL,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    result TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE mind (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE chat_mind (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE thoughts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    heartbeat INTEGER NOT NULL,
    day INTEGER NOT NULL,
    at INTEGER NOT NULL,
    place TEXT NOT NULL,
    text TEXT NOT NULL,
    action TEXT,
    accepted INTEGER,
    mood REAL NOT NULL,
    energy REAL NOT NULL
  );
  CREATE INDEX thoughts_day ON thoughts (day, id);
  `,
  `
  CREATE TABLE memory (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  CREATE TABLE memory_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    state TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE sleeps (
    day INTEGER PRIMARY KEY,
    real_at INTEGER NOT NULL,
    ms INTEGER,
    status TEXT NOT NULL,
    error TEXT,
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    dollars REAL NOT NULL DEFAULT 0,
    proposal TEXT,
    report TEXT
  );
  CREATE INDEX sleeps_real_at ON sleeps (real_at);
  `,
  `
  ALTER TABLE sleeps ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE sleeps ADD COLUMN tried_at INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE reads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL UNIQUE,
    day INTEGER NOT NULL,
    at INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    topic TEXT NOT NULL,
    status TEXT NOT NULL,
    ms INTEGER,
    error TEXT,
    title TEXT,
    url TEXT,
    site TEXT,
    summary TEXT,
    subjects TEXT,
    told_at INTEGER,
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    dollars REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX reads_real_at ON reads (real_at);
  CREATE TABLE interests (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  ALTER TABLE events ADD COLUMN link TEXT;
  `,
  `
  CREATE TABLE gifts (
    id TEXT PRIMARY KEY,
    visitor TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    note TEXT,
    picture TEXT,
    place TEXT,
    left_at INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    tried_at INTEGER,
    found_at INTEGER,
    judged_real_at INTEGER,
    outcome TEXT,
    caption TEXT,
    told_at INTEGER,
    ms INTEGER,
    error TEXT,
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    dollars REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX gifts_status ON gifts (status, left_at);
  CREATE INDEX gifts_visitor ON gifts (visitor, real_at);
  CREATE INDEX gifts_real_at ON gifts (real_at);
  CREATE TABLE seal (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE makes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL UNIQUE,
    day INTEGER NOT NULL,
    at INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    what TEXT NOT NULL,
    status TEXT NOT NULL,
    session TEXT,
    begun_real_at INTEGER,
    ms INTEGER,
    error TEXT,
    title TEXT,
    shows TEXT,
    picture TEXT,
    width INTEGER,
    height INTEGER,
    told_at INTEGER,
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    dollars REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX makes_status ON makes (status, id);
  CREATE INDEX makes_real_at ON makes (real_at);
  `,
  `
  CREATE TABLE pause (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    real_at INTEGER NOT NULL
  );
  CREATE TABLE turn_days (
    day_start INTEGER PRIMARY KEY,
    turns INTEGER NOT NULL,
    failed INTEGER NOT NULL,
    input_tokens INTEGER NOT NULL,
    cached_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    dollars REAL NOT NULL
  );
  `,
  // The need for company was renamed the social need.
  `
  UPDATE world
  SET state = json_remove(
    json_set(
      state,
      '$.creature.needs.social',
      json_extract(state, '$.creature.needs.company')
    ),
    '$.creature.needs.company'
  )
  WHERE json_extract(state, '$.creature.needs.company') IS NOT NULL;
  `,
  // What is told of a gift is kept with the gift's ID, so that the line can
  // go with the gift if an admin takes it off the island.
  `
  ALTER TABLE gifts ADD COLUMN removed_at INTEGER;
  ALTER TABLE events ADD COLUMN gift TEXT;
  CREATE INDEX events_gift ON events (gift) WHERE gift IS NOT NULL;
  `,
  // The Milk Bar became the Cafe. Its ID is changed wherever one is kept, and
  // its name in what Bigfish remembers, which is matched to places by name. The
  // diary keeps the name it had: what was written then is left as written.
  `
  UPDATE world SET state = replace(state, 'milk-bar', 'cafe');
  UPDATE loop SET state = replace(state, 'milk-bar', 'cafe');
  UPDATE mind SET state = replace(state, 'milk-bar', 'cafe');
  UPDATE thoughts SET place = 'cafe' WHERE place = 'milk-bar';
  UPDATE thoughts SET action = replace(action, 'milk-bar', 'cafe')
  WHERE action LIKE '%milk-bar%';
  UPDATE turns SET action = replace(action, 'milk-bar', 'cafe')
  WHERE action LIKE '%milk-bar%';
  UPDATE actions
  SET action = replace(action, 'milk-bar', 'cafe'),
      result = replace(result, 'milk-bar', 'cafe')
  WHERE action LIKE '%milk-bar%' OR result LIKE '%milk-bar%';
  UPDATE gifts SET place = 'cafe' WHERE place = 'milk-bar';
  UPDATE memory
  SET state = replace(replace(state, 'Milk Bar', 'Cafe'), 'milk bar', 'cafe');
  `,
  // What the watch last sent word of. With no row, the last word was that
  // all is well, or none has been sent yet.
  `
  CREATE TABLE watch (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    trouble TEXT NOT NULL,
    real_at INTEGER NOT NULL
  );
  `,
  // What Bigfish wonders about, and what it has come to think.
  `
  CREATE TABLE questions (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  // The letterbox went up at the Hollow, and everything a visitor leaves
  // goes into it. Whatever was lying about the island waiting to be come
  // across is in it now, and one Bigfish had begun to look at is put back.
  `
  UPDATE gifts SET place = 'hollow', found_at = NULL
  WHERE status != 'judged' AND place IS NOT NULL;
  `,
  // What is left is counted by where it was sent from as well as by who left
  // it. A gift is kept with a mark that stands for that, until the day is out.
  `
  ALTER TABLE gifts ADD COLUMN source TEXT;
  CREATE INDEX gifts_source ON gifts (source) WHERE source IS NOT NULL;
  `,
  // Bigfish's name on X: the sign-in, what has been written to Bigfish there,
  // what Bigfish has written, and who has asked not to be written to.
  `
  CREATE TABLE x (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  CREATE TABLE x_mentions (
    id TEXT PRIMARY KEY,
    author TEXT,
    handle TEXT,
    text TEXT,
    real_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    why TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    judged_real_at INTEGER,
    told_at INTEGER,
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    dollars REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX x_mentions_real_at ON x_mentions (real_at);
  CREATE TABLE x_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL UNIQUE,
    day INTEGER NOT NULL,
    at INTEGER NOT NULL,
    real_at INTEGER NOT NULL,
    text TEXT NOT NULL,
    mention TEXT,
    handle TEXT,
    status TEXT NOT NULL,
    post TEXT,
    error TEXT,
    told_at INTEGER
  );
  CREATE TABLE x_quiet (
    author TEXT PRIMARY KEY,
    real_at INTEGER NOT NULL
  );
  `,
  // The settings an admin may change while the island runs: how fast the
  // clock goes, and the most a day may cost. A row with no value leaves the
  // setting as `wrangler.jsonc` gives it.
  `
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
];

/**
 * Makes every change to the store that has not been made yet, in order. With
 * a number, it stops after that many: a store as it was before a later one.
 */
export const migrate = (
  sql: SqlStorage,
  through: number = MIGRATIONS.length
): void => {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY)"
  );

  const applied = sql
    .exec<{ version: number }>("SELECT MAX(version) AS version FROM migrations")
    .one().version;

  for (const [index, statements] of MIGRATIONS.entries()) {
    const version = index + 1;

    if (version > (applied ?? 0) && version <= through) {
      sql.exec(statements);
      sql.exec("INSERT INTO migrations (version) VALUES (?)", version);
    }
  }
};

/**
 * An interest as it was saved. One saved before the days it came up on were
 * counted has no count of them.
 */
type SavedInterest = Pick<Interest, "subject" | "touchedOn" | "weight"> &
  Partial<Interest>;

/**
 * The tables that hold a single row of JSON, and what each one's row holds.
 * A row is only ever written from the type given here, which is what lets it
 * be read back as that type.
 */
interface Saved {
  clock: ClockAnchor;
  interests: readonly SavedInterest[];
  loop: LoopState;
  memory: MemoryState;
  mind: SessionState;
  questions: QuestionState;
  seal: string;
  settings: Settings;
  world: World;
  x: XState;
}

type StateTable = keyof Saved;

const loadState = <Table extends StateTable>(
  sql: SqlStorage,
  table: Table
): Saved[Table] | null => {
  const [row] = sql
    .exec<{ state: string }>(`SELECT state FROM ${table} WHERE id = 1`)
    .toArray();

  if (!row) {
    return null;
  }

  // SAFETY: saveState is all that writes this row, and it takes only what the
  // table is declared to hold. A row written before a field was added lacks
  // that field, so loadMemory and loadLoop lay theirs over the defaults.
  return JSON.parse(row.state) as Saved[Table];
};

const saveState = <Table extends StateTable>(
  sql: SqlStorage,
  table: Table,
  state: Saved[Table]
): void => {
  sql.exec(
    `INSERT INTO ${table} (id, state) VALUES (1, ?)
     ON CONFLICT (id) DO UPDATE SET state = excluded.state`,
    JSON.stringify(state)
  );
};

/** A world saved before a field was added is given that field's default. */
export const loadWorld = (sql: SqlStorage): World | null => {
  const stored: World | null = loadState(sql, "world");

  return stored === null ? null : { ...NOTHING_FOUND, ...stored };
};

export const saveWorld = (sql: SqlStorage, world: World): void => {
  saveState(sql, "world", world);
};

export const loadClock = (sql: SqlStorage): ClockAnchor | null =>
  loadState(sql, "clock");

/**
 * What an admin has changed about how the island runs. An island nobody has
 * changed anything on has the settings `wrangler.jsonc` gives.
 */
export const loadSettings = (sql: SqlStorage): Settings => ({
  ...NO_SETTINGS,
  ...loadState(sql, "settings"),
});

export const saveSettings = (sql: SqlStorage, settings: Settings): void => {
  saveState(sql, "settings", settings);
};

/**
 * What is kept about Bigfish's name on X. A Bigfish that has never had one has
 * nothing kept, and one kept before a field was added is given its default.
 */
export const loadX = (sql: SqlStorage): XState => ({
  ...NO_X,
  ...loadState(sql, "x"),
});

export const saveX = (sql: SqlStorage, state: XState): void => {
  saveState(sql, "x", state);
};

export const saveClock = (sql: SqlStorage, anchor: ClockAnchor): void => {
  saveState(sql, "clock", anchor);
};

/**
 * The secret that visitors' cookies are sealed with. The world makes its own
 * the first time one is needed, and it never leaves this database.
 */
export const loadSeal = (sql: SqlStorage): string | null =>
  loadState(sql, "seal");

export const saveSeal = (sql: SqlStorage, secret: string): void => {
  saveState(sql, "seal", secret);
};

/** What the mind itself needs to keep across a restart, if it keeps anything. */
export const loadMind = (sql: SqlStorage): SessionState | null =>
  loadState(sql, "mind");

export const saveMind = (sql: SqlStorage, state: SessionState): void => {
  saveState(sql, "mind", state);
};

/** What Bigfish remembers. Before the first sleep, that is nothing. */
export const loadMemory = (sql: SqlStorage): MemoryState => {
  // A memory saved before a field was added is given that field's default.
  const stored: Partial<MemoryState> | null = loadState(sql, "memory");

  return { ...emptyMemory(), ...stored };
};

export const saveMemory = (sql: SqlStorage, state: MemoryState): void => {
  saveState(sql, "memory", state);
};

/** What Bigfish wonders about. Before the first sleep, that is nothing. */
export const loadQuestions = (sql: SqlStorage): QuestionState => {
  const stored: Partial<QuestionState> | null = loadState(sql, "questions");

  return { ...emptyQuestions(), ...stored };
};

export const saveQuestions = (sql: SqlStorage, state: QuestionState): void => {
  saveState(sql, "questions", state);
};

/** How many copies of memory are kept to go back to. */
const SNAPSHOTS_KEPT = 48;

/**
 * Keeps a copy of memory as it stands, so that a sleep which rewrites it
 * badly can be put right. Only the latest copies are kept. Nothing here puts
 * one back: that is for whoever keeps the world to do by hand, from the copy.
 */
export const snapshotMemory = (
  sql: SqlStorage,
  day: number,
  realAt: number,
  state: MemoryState
): void => {
  sql.exec(
    "INSERT INTO memory_snapshots (day, real_at, state) VALUES (?, ?, ?)",
    day,
    realAt,
    JSON.stringify(state)
  );
  sql.exec(
    `DELETE FROM memory_snapshots WHERE id NOT IN (
       SELECT id FROM memory_snapshots ORDER BY id DESC LIMIT ?
     )`,
    SNAPSHOTS_KEPT
  );
};

/** A loop saved before a field was added is given that field's default. */
export const loadLoop = (sql: SqlStorage): LoopState | null => {
  const stored: Partial<LoopState> | null = loadState(sql, "loop");

  return stored === null ? null : { ...createLoop(0), ...stored };
};

export const saveLoop = (sql: SqlStorage, loop: LoopState): void => {
  saveState(sql, "loop", loop);
};

export const appendEvents = (
  sql: SqlStorage,
  events: readonly WorldEvent[]
): void => {
  for (const event of events) {
    sql.exec(
      "INSERT INTO events (at, kind, text, link) VALUES (?, ?, ?, ?)",
      event.at,
      event.kind,
      event.text,
      event.link ?? null
    );
  }
};

// A type alias, not an interface, so it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
type EventRow = {
  at: number;
  kind: WorldEventKind;
  text: string;
  link: string | null;
};

const toEvent = ({ link, ...event }: EventRow): WorldEvent =>
  link === null ? event : { ...event, link };

/** The latest events, newest first. */
export const recentEvents = (sql: SqlStorage, limit: number): WorldEvent[] =>
  sql
    .exec<EventRow>(
      "SELECT at, kind, text, link FROM events ORDER BY id DESC LIMIT ?",
      limit
    )
    .toArray()
    .map(toEvent);

/** The events between two moments, oldest first. The second is left out. */
export const eventsBetween = (
  sql: SqlStorage,
  from: number,
  to: number
): WorldEvent[] =>
  sql
    .exec<EventRow>(
      `SELECT at, kind, text, link FROM events
       WHERE at >= ? AND at < ? ORDER BY id`,
      from,
      to
    )
    .toArray()
    .map(toEvent);

/** Writes a thought into the diary. */
export const logThought = (sql: SqlStorage, thought: Thought): void => {
  sql.exec(
    `INSERT INTO thoughts (
       heartbeat, day, at, place, text, action, accepted, mood, energy
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    thought.heartbeat,
    thought.day,
    thought.at,
    thought.place,
    thought.text,
    thought.action,
    thought.accepted,
    thought.mood,
    thought.energy
  );
};

/**
 * Everything Bigfish thought on one day, oldest first. Every turn's thought is
 * on record as it was given. One given again word for word on the very next
 * turn is read back as one thought.
 */
export const thoughtsOn = (sql: SqlStorage, day: number): Thought[] =>
  withoutRepeats(
    sql
      .exec<Thought>(
        `SELECT heartbeat, day, at, place, text, action, accepted, mood, energy
         FROM thoughts WHERE day = ? ORDER BY id`,
        day
      )
      .toArray()
  );

/** When a turn really happened and how long it really took, in milliseconds. */
export interface Timing {
  realAt: number;
  ms: number;
}

const flag = (value: boolean | null): number | null => {
  if (value === null) {
    return null;
  }

  return value ? 1 : 0;
};

/** Writes down how a turn went and what it cost. */
export const logTurn = (
  sql: SqlStorage,
  turn: TurnRecord,
  timing: Timing
): void => {
  const { spend } = turn;
  sql.exec(
    `INSERT INTO turns (
       heartbeat, at, real_at, ms, ok, error, action, accepted, model,
       input_tokens, cached_tokens, output_tokens, reasoning_tokens, dollars
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    turn.heartbeat,
    turn.at,
    timing.realAt,
    timing.ms,
    flag(turn.ok),
    turn.error,
    turn.action,
    flag(turn.accepted),
    spend?.model ?? null,
    spend?.usage.input ?? 0,
    spend?.usage.cached ?? 0,
    spend?.usage.output ?? 0,
    spend?.usage.reasoning ?? 0,
    spend?.dollars ?? 0
  );
};

/** Fills in what a turn cost, once that is known. */
export const settleTurn = (sql: SqlStorage, settled: Settled): void => {
  const { spend } = settled;
  sql.exec(
    `UPDATE turns
     SET model = ?, input_tokens = ?, cached_tokens = ?, output_tokens = ?,
         reasoning_tokens = ?, dollars = ?
     WHERE heartbeat = ?`,
    spend.model,
    spend.usage.input,
    spend.usage.cached,
    spend.usage.output,
    spend.usage.reasoning,
    spend.dollars,
    settled.heartbeat
  );
};

/** What has been spent on models, in dollars, since a real time. */
export const spentSince = (sql: SqlStorage, realAt: number): number =>
  sql
    .exec<{ dollars: number }>(
      `SELECT
         COALESCE((SELECT SUM(dollars) FROM turns WHERE real_at >= ?), 0) +
         COALESCE((SELECT SUM(dollars) FROM sleeps WHERE real_at >= ?), 0) +
         COALESCE((SELECT SUM(dollars) FROM reads WHERE real_at >= ?), 0) +
         COALESCE(
           (SELECT SUM(dollars) FROM gifts WHERE judged_real_at >= ?), 0
         ) +
         COALESCE((SELECT SUM(dollars) FROM makes WHERE real_at >= ?), 0) +
         COALESCE(
           (SELECT SUM(dollars) FROM x_mentions WHERE judged_real_at >= ?), 0
         )
         AS dollars`,
      realAt,
      realAt,
      realAt,
      realAt,
      realAt,
      realAt
    )
    .one().dollars;

/** When a night's work is being begun, and how often it may be. */
export interface SleepStart {
  /** The world time now. */
  at: number;
  realAt: number;
  /** How many times one night's work may be begun in all. */
  attempts: number;
  /** How long after a failed try the next may begin, in world milliseconds. */
  retryAfterMs: number;
}

/**
 * Notes that the work of a night's sleep is beginning, and says whether it
 * may. Each day's is done once. One that failed may be tried again, a while
 * later, until its tries run out.
 */
export const beginSleep = (
  sql: SqlStorage,
  day: number,
  start: SleepStart
): boolean => {
  const [begun] = sql
    .exec<{ status: string; attempts: number; tried_at: number }>(
      "SELECT status, attempts, tried_at FROM sleeps WHERE day = ?",
      day
    )
    .toArray();

  if (!begun) {
    sql.exec(
      `INSERT INTO sleeps (day, real_at, status, attempts, tried_at)
       VALUES (?, ?, 'running', 1, ?)`,
      day,
      start.realAt,
      start.at
    );

    return true;
  }

  if (
    begun.status !== "failed" ||
    begun.attempts >= start.attempts ||
    start.at - begun.tried_at < start.retryAfterMs
  ) {
    return false;
  }

  sql.exec(
    `UPDATE sleeps
     SET status = 'running', attempts = attempts + 1, tried_at = ?, error = NULL
     WHERE day = ?`,
    start.at,
    day
  );

  return true;
};

/** How the work of a night's sleep ended. */
export interface SleepEnd {
  ok: boolean;
  /** How long it really took, in milliseconds. */
  ms: number;
  error: string | null;
  spend: Spend | null;
  /** What was proposed, and what the rules made of it. */
  proposal: Proposal | null;
  report: Report | null;
}

export const endSleep = (sql: SqlStorage, day: number, end: SleepEnd): void => {
  const { spend } = end;
  sql.exec(
    // What an earlier try at the same night cost is kept and added to.
    `UPDATE sleeps
     SET ms = ?, status = ?, error = ?, model = COALESCE(?, model),
         input_tokens = input_tokens + ?,
         cached_tokens = cached_tokens + ?,
         output_tokens = output_tokens + ?,
         reasoning_tokens = reasoning_tokens + ?,
         dollars = dollars + ?, proposal = ?, report = ?
     WHERE day = ?`,
    end.ms,
    end.ok ? "done" : "failed",
    end.error,
    spend?.model ?? null,
    spend?.usage.input ?? 0,
    spend?.usage.cached ?? 0,
    spend?.usage.output ?? 0,
    spend?.usage.reasoning ?? 0,
    spend?.dollars ?? 0,
    end.proposal === null ? null : JSON.stringify(end.proposal),
    end.report === null ? null : JSON.stringify(end.report),
    day
  );
};

/**
 * Gives up on any night's work that was under way. It is called when the
 * server starts, by which time whatever was doing that work has gone.
 */
export const abandonSleeps = (sql: SqlStorage): void => {
  sql.exec(
    `UPDATE sleeps SET status = 'failed', error = 'Interrupted by a restart.'
     WHERE status = 'running'`
  );
};

/**
 * A day before a given one that Bigfish thought on and that nothing has gone
 * over, or null if there is none. It is the latest such day, and it has to
 * be later than every day that was begun on: a day that failed is not gone
 * back to, and a world that went a long while with nothing remembered is
 * not gone over day by day once it can be.
 */
export const missedDay = (sql: SqlStorage, before: number): number | null =>
  sql
    .exec<{ day: number | null }>(
      `SELECT MAX(day) AS day FROM thoughts
       WHERE day < ? AND day > COALESCE((SELECT MAX(day) FROM sleeps), 0)`,
      before
    )
    .one().day;

/** Something Bigfish sat down at the old computer to look up. */
export interface Asked {
  /** The call that asked for it. One call is one look. */
  callId: string;
  day: number;
  at: number;
  realAt: number;
  topic: string;
}

/**
 * Puts a look in the queue. It is written with the action that asked for it,
 * so a look is queued exactly once however the turn then goes.
 */
export const queueRead = (sql: SqlStorage, asked: Asked): void => {
  sql.exec(
    `INSERT OR IGNORE INTO reads (call_id, day, at, real_at, topic, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    asked.callId,
    asked.day,
    asked.at,
    asked.realAt,
    asked.topic
  );
};

/** The look that has waited longest, if any is waiting. */
export const nextRead = (
  sql: SqlStorage
): { id: number; topic: string } | null => {
  const [row] = sql
    .exec<{ id: number; topic: string }>(
      "SELECT id, topic FROM reads WHERE status = 'pending' ORDER BY id LIMIT 1"
    )
    .toArray();

  return row ?? null;
};

export const beginRead = (sql: SqlStorage, id: number): void => {
  sql.exec("UPDATE reads SET status = 'running' WHERE id = ?", id);
};

/** How a look ended. */
export interface ReadEnd {
  ok: boolean;
  /** How long it really took, in milliseconds. */
  ms: number;
  error: string | null;
  /** What was found. Null if nothing was, or nothing fit to keep. */
  reading: Reading | null;
  spend: Spend | null;
}

/** A spend as the columns that hold one: the model, the tokens, the dollars. */
export const spendColumns = (spend: Spend | null): (string | number | null)[] =>
  spend === null
    ? [null, 0, 0, 0, 0, 0]
    : [
        spend.model,
        spend.usage.input,
        spend.usage.cached,
        spend.usage.output,
        spend.usage.reasoning,
        spend.dollars,
      ];

const readingColumns = (reading: Reading | null): (string | null)[] =>
  reading === null
    ? [null, null, null, null, null]
    : [
        reading.title,
        reading.url,
        reading.site,
        reading.summary,
        JSON.stringify(reading.subjects),
      ];

export const endRead = (sql: SqlStorage, id: number, end: ReadEnd): void => {
  sql.exec(
    `UPDATE reads
     SET status = ?, ms = ?, error = ?, title = ?, url = ?, site = ?,
         summary = ?, subjects = ?, model = ?, input_tokens = ?,
         cached_tokens = ?, output_tokens = ?, reasoning_tokens = ?,
         dollars = ?
     WHERE id = ?`,
    end.ok ? "done" : "failed",
    end.ms,
    end.error,
    ...readingColumns(end.reading),
    ...spendColumns(end.spend),
    id
  );
};

/**
 * Gives up on any look that was under way. It is called when the server
 * starts, by which time whatever was doing the looking has gone.
 */
export const abandonReads = (sql: SqlStorage): void => {
  sql.exec(
    `UPDATE reads SET status = 'failed', error = 'Interrupted by a restart.'
     WHERE status = 'running'`
  );
};

// A type alias, not an interface, so it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
type ReadRow = {
  id: number;
  topic: string;
  status: string;
  title: string | null;
  url: string | null;
  site: string | null;
  summary: string | null;
  subjects: string | null;
};

/** A look that is over, and what it found. */
export interface Looked {
  id: number;
  topic: string;
  /** Whether the looking itself worked, whatever it found. */
  ok: boolean;
  reading: Reading | null;
}

/** The looks that are over and that Bigfish has not been told about. */
export const untoldReads = (sql: SqlStorage): Looked[] =>
  sql
    .exec<ReadRow>(
      `SELECT id, topic, status, title, url, site, summary, subjects
       FROM reads
       WHERE told_at IS NULL AND status IN ('done', 'failed') ORDER BY id`
    )
    .toArray()
    .map((row) => ({
      id: row.id,
      ok: row.status === "done",
      reading:
        row.title === null ||
        row.url === null ||
        row.site === null ||
        row.summary === null
          ? null
          : {
              site: row.site,
              // SAFETY: endRead is all that fills this column, and it writes
              // a reading's subjects, which are a list of strings.
              subjects: JSON.parse(row.subjects ?? "[]") as string[],
              summary: row.summary,
              title: row.title,
              url: row.url,
            },
      topic: row.topic,
    }));

export const markTold = (sql: SqlStorage, id: number, at: number): void => {
  sql.exec("UPDATE reads SET told_at = ? WHERE id = ?", at, id);
};

/**
 * What Bigfish has been curious about. An interest saved before the days it
 * came up on were counted is taken to have come up on one.
 */
export const loadInterests = (sql: SqlStorage): Interest[] =>
  (loadState(sql, "interests") ?? []).map((interest) => ({
    days: 1,
    fedOn: interest.touchedOn,
    ...interest,
  }));

export const saveInterests = (
  sql: SqlStorage,
  interests: readonly Interest[]
): void => {
  saveState(sql, "interests", interests);
};

/**
 * Writes an action down by the ID of the call that asked for it. A call can
 * only be written down once: a second attempt fails, and takes the rest of
 * its transaction with it.
 */
export const recordAction = (sql: SqlStorage, done: Done): void => {
  sql.exec(
    "INSERT INTO actions (call_id, heartbeat, at, action, result) VALUES (?, ?, ?, ?, ?)",
    done.callId,
    done.heartbeat,
    done.at,
    JSON.stringify(done.action),
    JSON.stringify(done.result)
  );
};

/** The result of an action that has been carried out, if this call has been. */
export const findAction = (
  sql: SqlStorage,
  callId: string
): ActionResult | null => {
  const [row] = sql
    .exec<{ result: string }>(
      "SELECT result FROM actions WHERE call_id = ?",
      callId
    )
    .toArray();

  // SAFETY: recordAction is all that writes this column, from a result.
  return row ? (JSON.parse(row.result) as ActionResult) : null;
};
