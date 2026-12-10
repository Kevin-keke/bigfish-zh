import type { Spend } from "../mind/mind.ts";
import type { Dropped, Sent } from "../x.ts";
import { spendColumns } from "./store.ts";

/**
 * What has been written to Bigfish on X, and what Bigfish has written there.
 *
 * Something written to Bigfish is taken in, looked at as a note in the
 * letterbox is, and then either waits for an answer or is let go. A post of
 * Bigfish's is queued with the action that asked for it, sent once, and told
 * to Bigfish and to anyone watching.
 */

/** Something written to Bigfish, as it is taken in. */
export interface Taken {
  /** What X calls the post. */
  id: string;
  /** X's own ID for whoever wrote it, if X said. */
  author: string | null;
  /** The name they write under. Null for one that is not kept. */
  handle: string | null;
  /** What it says, tidied. Null for one that is not kept. */
  text: string | null;
  realAt: number;
  /** Why it was let go at the door, or null if it is to be looked at. */
  why: Dropped | null;
}

/**
 * Writes down a post that names Bigfish: one to be looked at, or one that was
 * let go at the door, which is kept without its words so that it is counted
 * and never read twice.
 */
export const takeMention = (sql: SqlStorage, taken: Taken): void => {
  sql.exec(
    `INSERT OR IGNORE INTO x_mentions
       (id, author, handle, text, real_at, status, why)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    taken.id,
    taken.author,
    taken.handle,
    taken.text,
    taken.realAt,
    taken.why === null ? "new" : "dropped",
    taken.why
  );
};

const count = (
  sql: SqlStorage,
  query: string,
  ...values: (string | number)[]
) => sql.exec<{ count: number }>(query, ...values).one().count;

/** How many posts X has handed over since a real time, whatever became of them. */
export const mentionsReadSince = (sql: SqlStorage, realAt: number): number =>
  count(
    sql,
    "SELECT COUNT(*) AS count FROM x_mentions WHERE real_at >= ?",
    realAt
  );

/** How many things one person has had taken in since a real time. */
export const takenInFrom = (
  sql: SqlStorage,
  author: string,
  realAt: number
): number =>
  count(
    sql,
    `SELECT COUNT(*) AS count FROM x_mentions
     WHERE author = ? AND real_at >= ? AND status != 'dropped'`,
    author,
    realAt
  );

/** How many things are being looked at, or are waiting for an answer. */
export const mentionsHeld = (sql: SqlStorage): number =>
  count(
    sql,
    `SELECT COUNT(*) AS count FROM x_mentions
     WHERE status IN ('new', 'judging', 'waiting')`
  );

/** Whether someone has asked not to be written to. */
export const isQuiet = (sql: SqlStorage, author: string): boolean =>
  count(sql, "SELECT COUNT(*) AS count FROM x_quiet WHERE author = ?", author) >
  0;

/**
 * Notes that someone has asked not to be written to, and lets go of
 * anything of theirs that was waiting.
 */
export const hush = (sql: SqlStorage, author: string, realAt: number): void => {
  sql.exec(
    "INSERT OR IGNORE INTO x_quiet (author, real_at) VALUES (?, ?)",
    author,
    realAt
  );
  sql.exec(
    `UPDATE x_mentions SET status = 'dropped', why = 'quiet', text = NULL
     WHERE author = ? AND status IN ('new', 'judging', 'waiting')`,
    author
  );
};

/** Something written to Bigfish that is to be looked at. */
// A type alias, not an interface, so it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Mention = {
  id: string;
  author: string;
  handle: string;
  text: string;
};

/**
 * The thing that has waited longest to be looked at, if there is one. One
 * that went wrong is left a while before it is looked at again.
 */
export const nextMention = (
  sql: SqlStorage,
  realAt: number,
  retryMs: number
): Mention | null => {
  const [row] = sql
    .exec<Mention>(
      `SELECT id, author, handle, text FROM x_mentions
       WHERE status = 'new'
         AND (judged_real_at IS NULL OR judged_real_at <= ?)
       ORDER BY real_at, id LIMIT 1`,
      realAt - retryMs
    )
    .toArray();

  return row ?? null;
};

export const beginWeighing = (sql: SqlStorage, id: string): void => {
  sql.exec("UPDATE x_mentions SET status = 'judging' WHERE id = ?", id);
};

/**
 * Puts back anything that was being looked at. It is called when the server
 * starts, by which time whatever was doing the looking has gone.
 */
export const abandonWeighing = (sql: SqlStorage): void => {
  sql.exec("UPDATE x_mentions SET status = 'new' WHERE status = 'judging'");
};

/** How looking at something written to Bigfish ended. */
export interface Weighed {
  /** Why it is let go, or null if it is to wait for an answer. */
  why: Dropped | null;
  /** Whether the looking itself went wrong, so that it may be tried again. */
  failed: boolean;
  /** How many times it may be looked at in all. */
  attempts: number;
  realAt: number;
  spend: Spend | null;
}

/**
 * Writes down what came of looking at something. One that could not be
 * looked at goes back to be tried again, until it has been tried enough.
 * What it cost is added to what earlier tries cost.
 */
export const endWeighing = (
  sql: SqlStorage,
  id: string,
  weighed: Weighed
): void => {
  const [model, input, cached, output, reasoning, dollars] = spendColumns(
    weighed.spend
  );

  sql.exec(
    `UPDATE x_mentions
     SET attempts = attempts + 1,
         judged_real_at = ?,
         model = COALESCE(?, model),
         input_tokens = input_tokens + ?,
         cached_tokens = cached_tokens + ?,
         output_tokens = output_tokens + ?,
         reasoning_tokens = reasoning_tokens + ?,
         dollars = dollars + ?
     WHERE id = ?`,
    weighed.realAt,
    model,
    input,
    cached,
    output,
    reasoning,
    dollars,
    id
  );

  if (weighed.failed) {
    sql.exec(
      `UPDATE x_mentions
       SET status = CASE WHEN attempts >= ? THEN 'dropped' ELSE 'new' END,
           why = CASE WHEN attempts >= ? THEN 'lost' ELSE NULL END,
           text = CASE WHEN attempts >= ? THEN NULL ELSE text END
       WHERE id = ? AND status = 'judging'`,
      weighed.attempts,
      weighed.attempts,
      weighed.attempts,
      id
    );

    return;
  }

  sql.exec(
    `UPDATE x_mentions
     SET status = ?, why = ?, text = CASE WHEN ? THEN text ELSE NULL END
     WHERE id = ? AND status = 'judging'`,
    weighed.why === null ? "waiting" : "dropped",
    weighed.why,
    weighed.why === null ? 1 : 0,
    id
  );
};

/** Something written to Bigfish, as it is told and shown. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Waiting = {
  id: string;
  handle: string;
  text: string;
};

/** What is waiting for an answer that Bigfish has not been told of. */
export const untoldMentions = (sql: SqlStorage): Waiting[] =>
  sql
    .exec<Waiting>(
      `SELECT id, handle, text FROM x_mentions
       WHERE status = 'waiting' AND told_at IS NULL ORDER BY real_at, id`
    )
    .toArray();

export const markMentionTold = (
  sql: SqlStorage,
  id: string,
  at: number
): void => {
  sql.exec("UPDATE x_mentions SET told_at = ? WHERE id = ?", at, id);
};

/** What is waiting for an answer, oldest first. */
export const waitingMentions = (sql: SqlStorage): Waiting[] =>
  sql
    .exec<Waiting>(
      `SELECT id, handle, text FROM x_mentions
       WHERE status = 'waiting' ORDER BY real_at, id`
    )
    .toArray();

/**
 * The thing someone wrote that is waiting for an answer, by the name they
 * write under, whatever its capitals. The oldest, if there are two.
 */
export const mentionFrom = (
  sql: SqlStorage,
  handle: string
): Waiting | null => {
  const [row] = sql
    .exec<Waiting>(
      `SELECT id, handle, text FROM x_mentions
       WHERE status = 'waiting' AND lower(handle) = lower(?)
       ORDER BY real_at, id LIMIT 1`,
      handle
    )
    .toArray();

  return row ?? null;
};

/** Lets go of what has waited for an answer since before a real time. */
export const lapseMentions = (sql: SqlStorage, before: number): number =>
  sql.exec(
    `UPDATE x_mentions SET status = 'lapsed'
     WHERE status = 'waiting' AND real_at < ?`,
    before
  ).rowsWritten;

/**
 * Forgets what was written to Bigfish before a real time and is done with:
 * answered, let go or never taken in. One that was looked at is kept as what
 * looking at it cost and nothing more, under a name of the store's own in
 * place of the one X gave it, so that what has been spent never grows less.
 * The rest go altogether. It answers with how many were forgotten.
 */
export const forgetMentions = (sql: SqlStorage, before: number): number => {
  const emptied = sql.exec(
    `UPDATE x_mentions
     SET id = 'forgotten-' || rowid, author = NULL, handle = NULL,
         text = NULL, status = 'forgotten'
     WHERE real_at < ? AND judged_real_at IS NOT NULL
       AND status NOT IN ('new', 'judging', 'waiting', 'forgotten')`,
    before
  ).rowsWritten;

  const gone = sql.exec(
    `DELETE FROM x_mentions
     WHERE real_at < ? AND judged_real_at IS NULL
       AND status NOT IN ('new', 'judging', 'waiting')`,
    before
  ).rowsWritten;

  return emptied + gone;
};

/** Something Bigfish got the phone out to write for X. */
export interface Drafted {
  /** The call that asked for it. One call is one post. */
  callId: string;
  day: number;
  at: number;
  realAt: number;
  text: string;
  /** What it answers, if it is an answer. */
  answers: { id: string; handle: string } | null;
}

/**
 * Puts a post in the queue, and marks what it answers as answered. It is
 * written with the action that asked for it, so a post is queued exactly
 * once however the turn then goes.
 */
export const queuePost = (sql: SqlStorage, drafted: Drafted): void => {
  sql.exec(
    `INSERT OR IGNORE INTO x_posts
       (call_id, day, at, real_at, text, mention, handle, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    drafted.callId,
    drafted.day,
    drafted.at,
    drafted.realAt,
    drafted.text,
    drafted.answers?.id ?? null,
    drafted.answers?.handle ?? null
  );

  if (drafted.answers !== null) {
    sql.exec(
      "UPDATE x_mentions SET status = 'answered' WHERE id = ?",
      drafted.answers.id
    );
  }
};

/** A post that is waiting to be sent. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Queued = {
  id: number;
  text: string;
  /** The post it answers, if it is an answer. */
  mention: string | null;
};

/** The post that has waited longest to be sent, if any is waiting. */
export const nextPost = (sql: SqlStorage): Queued | null => {
  const [row] = sql
    .exec<Queued>(
      `SELECT id, text, mention FROM x_posts
       WHERE status = 'pending' ORDER BY id LIMIT 1`
    )
    .toArray();

  return row ?? null;
};

export const beginPost = (sql: SqlStorage, id: number): void => {
  sql.exec("UPDATE x_posts SET status = 'sending' WHERE id = ?", id);
};

/** Writes down how sending a post ended: what X calls it, or why it did not go. */
export const endPost = (
  sql: SqlStorage,
  id: number,
  end: { post: string | null; error: string | null }
): void => {
  sql.exec(
    "UPDATE x_posts SET status = ?, post = ?, error = ? WHERE id = ?",
    end.post === null ? "failed" : "sent",
    end.post,
    end.error,
    id
  );
};

/**
 * Gives up on any post that was being sent. It is called when the server
 * starts. Such a post may have gone out or may not have, and it is never
 * sent again: two of one post would be worse than none.
 */
export const abandonPosts = (sql: SqlStorage): void => {
  sql.exec(
    `UPDATE x_posts
     SET status = 'failed',
         error = 'Interrupted by a restart. It may have gone out.'
     WHERE status = 'sending'`
  );
};

// oxlint-disable-next-line typescript/consistent-type-definitions
type SentRow = Sent & { id: number };

/** The posts that are over, sent or not, that Bigfish has not been told about. */
export const untoldPosts = (sql: SqlStorage): SentRow[] =>
  sql
    .exec<SentRow>(
      `SELECT id, text, handle, post FROM x_posts
       WHERE told_at IS NULL AND status IN ('sent', 'failed') ORDER BY id`
    )
    .toArray();

export const markPostTold = (sql: SqlStorage, id: number, at: number): void => {
  sql.exec("UPDATE x_posts SET told_at = ? WHERE id = ?", at, id);
};

/** How much Bigfish has written for X on one day of its life. */
// oxlint-disable-next-line typescript/consistent-type-definitions
export type Written = {
  /** Posts of its own. */
  posts: number;
  /** Answers. */
  replies: number;
  /** The island's time of the last post of its own, on any day. */
  postedAt: number | null;
};

/**
 * What Bigfish has got the phone out to write on a day. Every one counts,
 * whether or not it went out: the day's share is of goes at writing one.
 */
export const writtenOn = (sql: SqlStorage, day: number): Written =>
  sql
    .exec<Written>(
      `SELECT
         COALESCE(SUM(day = ? AND mention IS NULL), 0) AS posts,
         COALESCE(SUM(day = ? AND mention IS NOT NULL), 0) AS replies,
         MAX(CASE WHEN mention IS NULL THEN at END) AS postedAt
       FROM x_posts`,
      day,
      day
    )
    .one();
