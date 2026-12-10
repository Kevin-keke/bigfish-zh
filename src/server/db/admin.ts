import type { TurnSeen } from "../../world/admin.ts";
import type { SpendRow } from "../admin.ts";
import { REAL_DAY_MS } from "../budget.ts";
import type { Trouble } from "../watch.ts";
import { isTrouble } from "../watch.ts";

/**
 * What the admin page reads and changes: whether Bigfish is paused, what has
 * been spent, how the loop is doing, and the turn log's upkeep.
 */

/** The real time Bigfish was paused, or null if Bigfish is not. */
export const pausedSince = (sql: SqlStorage): number | null => {
  const [row] = sql
    .exec<{ real_at: number }>("SELECT real_at FROM pause WHERE id = 1")
    .toArray();

  return row?.real_at ?? null;
};

/** Pauses Bigfish. A Bigfish who is paused already stays paused since then. */
export const setPaused = (sql: SqlStorage, realAt: number): void => {
  sql.exec("INSERT OR IGNORE INTO pause (id, real_at) VALUES (1, ?)", realAt);
};

export const clearPaused = (sql: SqlStorage): void => {
  sql.exec("DELETE FROM pause WHERE id = 1");
};

/**
 * The trouble the watch last sent word of, or null if its last word was
 * that all is well, or it has sent none.
 */
export const toldOf = (sql: SqlStorage): Trouble | null => {
  const [row] = sql
    .exec<{ trouble: string }>("SELECT trouble FROM watch WHERE id = 1")
    .toArray();

  return row !== undefined && isTrouble(row.trouble) ? row.trouble : null;
};

/** Keeps what the watch has just sent word of: a trouble, or all being well. */
export const saveTold = (
  sql: SqlStorage,
  trouble: Trouble | null,
  realAt: number
): void => {
  if (trouble === null) {
    sql.exec("DELETE FROM watch WHERE id = 1");

    return;
  }

  sql.exec(
    `INSERT INTO watch (id, trouble, real_at) VALUES (1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       trouble = excluded.trouble, real_at = excluded.real_at`,
    trouble,
    realAt
  );
};

/** The real day a moment falls in, as SQLite works it out, in whole numbers. */
const dayOf = (column: string): string =>
  `(${column} / ${REAL_DAY_MS}) * ${REAL_DAY_MS}`;

/**
 * Removes the turns logged before a real moment, and the actions that went
 * with them. What they cost is added to their day's line first, so the
 * money is still accounted for. It answers with how many turns went.
 */
export const pruneTurns = (sql: SqlStorage, before: number): number => {
  sql.exec(
    `INSERT INTO turn_days (
       day_start, turns, failed, input_tokens, cached_tokens, output_tokens,
       dollars
     )
     SELECT ${dayOf("real_at")}, COUNT(*), SUM(1 - ok), SUM(input_tokens),
            SUM(cached_tokens), SUM(output_tokens), SUM(dollars)
     FROM turns WHERE real_at < ? GROUP BY 1
     ON CONFLICT (day_start) DO UPDATE SET
       turns = turns + excluded.turns,
       failed = failed + excluded.failed,
       input_tokens = input_tokens + excluded.input_tokens,
       cached_tokens = cached_tokens + excluded.cached_tokens,
       output_tokens = output_tokens + excluded.output_tokens,
       dollars = dollars + excluded.dollars`,
    before
  );
  const gone = sql.exec("DELETE FROM turns WHERE real_at < ?", before);
  // An action is only looked up again while its turn is under way, and a
  // turn older than every turn that is left is long over.
  sql.exec(
    "DELETE FROM actions WHERE heartbeat < (SELECT MIN(heartbeat) FROM turns)"
  );

  return gone.rowsWritten;
};

/** One kind of spending, by the day, from the rows of a query that lists it. */
const byDay = (sql: SqlStorage, rows: string, since: number): SpendRow[] =>
  sql
    .exec<SpendRow>(
      `SELECT day_start, kind, SUM(dollars) AS dollars, SUM(calls) AS calls
       FROM (${rows}) WHERE day_start >= ? GROUP BY day_start, kind`,
      since
    )
    .toArray();

/**
 * What was spent on each real day from a moment on, by what it went on.
 * Turns that have been pruned are counted from their day's line. It is asked
 * in two parts, because SQLite here joins no more than five lists into one.
 */
export const spendSince = (sql: SqlStorage, since: number): SpendRow[] => [
  ...byDay(
    sql,
    `SELECT ${dayOf("real_at")} AS day_start, 'mind' AS kind, dollars,
            1 AS calls
     FROM turns
     UNION ALL
     SELECT day_start, 'mind', dollars, turns FROM turn_days
     UNION ALL
     SELECT ${dayOf("judged_real_at")}, 'gifts', dollars, 1 FROM x_mentions
     WHERE judged_real_at IS NOT NULL`,
    since
  ),
  ...byDay(
    sql,
    `SELECT ${dayOf("real_at")} AS day_start, 'sleep' AS kind, dollars,
            1 AS calls
     FROM sleeps
     UNION ALL
     SELECT ${dayOf("real_at")}, 'reading', dollars, 1 FROM reads
     UNION ALL
     SELECT ${dayOf("judged_real_at")}, 'gifts', dollars, 1 FROM gifts
     WHERE judged_real_at IS NOT NULL
     UNION ALL
     SELECT ${dayOf("real_at")}, 'making', dollars, 1 FROM makes`,
    since
  ),
];

/** Everything that has ever been spent, in dollars. */
export const spentEver = (sql: SqlStorage): number =>
  sql
    .exec<{ dollars: number }>(
      `SELECT
         COALESCE((SELECT SUM(dollars) FROM turns), 0) +
         COALESCE((SELECT SUM(dollars) FROM turn_days), 0) +
         COALESCE((SELECT SUM(dollars) FROM sleeps), 0) +
         COALESCE((SELECT SUM(dollars) FROM reads), 0) +
         COALESCE((SELECT SUM(dollars) FROM gifts), 0) +
         COALESCE((SELECT SUM(dollars) FROM makes), 0) +
         COALESCE((SELECT SUM(dollars) FROM x_mentions), 0) AS dollars`
    )
    .one().dollars;

// A type alias, not an interface, so that it fits the row type SQLite expects.
// oxlint-disable-next-line typescript/consistent-type-definitions
type TurnRow = {
  real_at: number;
  ok: number;
  error: string | null;
  ms: number;
  action: string | null;
};

const seen = (row: TurnRow): TurnSeen => ({
  action: row.action,
  error: row.error,
  ms: row.ms,
  ok: row.ok === 1,
  realAt: row.real_at,
});

/** The latest turns in the log, newest first: all of them, or the failures. */
export const latestTurns = (
  sql: SqlStorage,
  limit: number,
  only: "any" | "failed"
): TurnSeen[] =>
  sql
    .exec<TurnRow>(
      `SELECT real_at, ok, error, ms, action FROM turns
       WHERE ok <= ? ORDER BY id DESC LIMIT ?`,
      only === "failed" ? 0 : 1,
      limit
    )
    .toArray()
    .map(seen);
