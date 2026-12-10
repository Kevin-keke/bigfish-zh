import type { Made } from "../jobs/maker.ts";
import type { Finished, MadeRow, Making } from "../makes.ts";
import type { Spend } from "../mind/mind.ts";
import { spendColumns } from "./store.ts";

/**
 * What Bigfish has set out to make at the workbench, and what came of each
 * thing. One is queued with the action that asked for it, made by a session
 * that is looked in on until it is over, and then told to Bigfish and to
 * anyone watching.
 */

/** Something Bigfish stood at the workbench to make. */
export interface Wanted {
  /** The call that asked for it. One call is one thing made. */
  callId: string;
  day: number;
  at: number;
  realAt: number;
  what: string;
}

/**
 * Puts a thing in the queue. It is written with the action that asked for
 * it, so it is queued exactly once however the turn then goes.
 */
export const queueMake = (sql: SqlStorage, wanted: Wanted): void => {
  sql.exec(
    `INSERT OR IGNORE INTO makes (call_id, day, at, real_at, what, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    wanted.callId,
    wanted.day,
    wanted.at,
    wanted.realAt,
    wanted.what
  );
};

/** The thing that is being made, or has waited longest to be, if any. */
export const nextMake = (sql: SqlStorage): Making | null => {
  const [row] = sql
    .exec<Making>(
      `SELECT id, what, status, session, begun_real_at FROM makes
       WHERE status IN ('pending', 'making') ORDER BY id LIMIT 1`
    )
    .toArray();

  return row ?? null;
};

/** Notes the session that has started on a thing, and when it did. */
export const beginMake = (
  sql: SqlStorage,
  id: number,
  session: string,
  realAt: number
): void => {
  sql.exec(
    `UPDATE makes SET status = 'making', session = ?, begun_real_at = ?
     WHERE id = ?`,
    session,
    realAt,
    id
  );
};

/** How making a thing ended. */
export interface MakeEnd {
  /** Why nothing came of it, if nothing did. */
  error: string | null;
  /** The words for what was made. Null if nothing was. */
  made: Made | null;
  /** Where its picture is kept, and how big that is. Null without one. */
  picture: { key: string; width: number; height: number } | null;
  /** How long it really took, in milliseconds. */
  ms: number;
  spend: Spend | null;
}

/** Writes down how a thing came out. It is made only if it has a picture. */
export const endMake = (sql: SqlStorage, id: number, end: MakeEnd): void => {
  const made = end.picture === null ? null : end.made;
  sql.exec(
    `UPDATE makes
     SET status = ?, ms = ?, error = ?, title = ?, shows = ?, picture = ?,
         width = ?, height = ?, model = ?, input_tokens = ?,
         cached_tokens = ?, output_tokens = ?, reasoning_tokens = ?,
         dollars = ?
     WHERE id = ?`,
    made === null ? "failed" : "done",
    end.ms,
    made === null ? (end.error ?? "Nothing came of it.") : null,
    made?.title ?? null,
    made?.shows ?? null,
    made === null ? null : (end.picture?.key ?? null),
    made === null ? null : (end.picture?.width ?? null),
    made === null ? null : (end.picture?.height ?? null),
    ...spendColumns(end.spend),
    id
  );
};

/** The things that are over and that Bigfish has not been told about. */
export const untoldMakes = (sql: SqlStorage): Finished[] =>
  sql
    .exec<Finished>(
      `SELECT id, what, status, title, shows FROM makes
       WHERE told_at IS NULL AND status IN ('done', 'failed') ORDER BY id`
    )
    .toArray();

export const markMakeTold = (sql: SqlStorage, id: number, at: number): void => {
  sql.exec("UPDATE makes SET told_at = ? WHERE id = ?", at, id);
};

/** What Bigfish has made and been told of, newest first. */
export const madeThings = (sql: SqlStorage, limit: number): MadeRow[] =>
  sql
    .exec<MadeRow>(
      `SELECT id, what, title, shows, width, height, told_at FROM makes
       WHERE status = 'done' AND told_at IS NOT NULL
       ORDER BY id DESC LIMIT ?`,
      limit
    )
    .toArray();

/** How many things Bigfish has made and been told of, in all. */
export const madeCount = (sql: SqlStorage): number =>
  sql
    .exec<{ total: number }>(
      `SELECT COUNT(*) AS total FROM makes
       WHERE status = 'done' AND told_at IS NOT NULL`
    )
    .one().total;

/**
 * What the thing Bigfish made on a day is called, once Bigfish has been told of
 * it. Null on a day with nothing made, and on one when what Bigfish set out
 * to make would not come together.
 */
export const thingMadeOn = (sql: SqlStorage, day: number): string | null =>
  sql
    .exec<{ title: string }>(
      `SELECT title FROM makes
       WHERE day = ? AND status = 'done' AND told_at IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
      day
    )
    .toArray()[0]?.title ?? null;

/** What the last few things Bigfish made are called, newest first. */
export const madeTitles = (sql: SqlStorage, limit: number): string[] =>
  madeThings(sql, limit).map((row) => row.title);

/**
 * Where the picture of a made thing is kept, if it may be shown: only once
 * Bigfish and anyone watching have been told of it.
 */
export const shownMade = (sql: SqlStorage, id: number): string | null =>
  sql
    .exec<{ picture: string }>(
      `SELECT picture FROM makes
       WHERE id = ? AND status = 'done' AND told_at IS NOT NULL
         AND picture IS NOT NULL`,
      id
    )
    .toArray()[0]?.picture ?? null;
