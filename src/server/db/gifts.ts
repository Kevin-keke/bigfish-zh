import type { GiftFate, GiftKind, GiftOnMap } from "../../world/gifts.ts";
import type { PlaceId } from "../../world/map.ts";
import type { WorldEvent, WorldEventKind } from "../../world/world.ts";
import type {
  AdminRow,
  Earlier,
  Found,
  KeptRow,
  Opened,
  OwnRow,
} from "../gifts.ts";
import type { Judged } from "../jobs/gifts.ts";
import type { Spend } from "../mind/mind.ts";
import { spendColumns } from "./store.ts";

/**
 * What visitors have left for Bigfish, and what became of each thing. A gift
 * waits where it landed until Bigfish comes across it, is judged once, and is
 * then told to Bigfish and to anyone watching.
 */

/** A gift as it arrives, already checked. */
export interface NewGift {
  id: string;
  /** The visitor's ID from their cookie. It is never shown to anyone. */
  visitor: string;
  name: string;
  kind: GiftKind;
  note: string | null;
  /** Where a picture is kept, by its key in the bucket. */
  picture: string | null;
  place: PlaceId;
  /** The world time it landed. */
  at: number;
  realAt: number;
  /**
   * A mark that stands for where it was sent from on the day it was left,
   * which what is left from one address is counted by. Null where nothing
   * said where that was, and once the day is over.
   */
  source: string | null;
}

export const addGift = (sql: SqlStorage, gift: NewGift): void => {
  sql.exec(
    `INSERT INTO gifts (
       id, visitor, name, kind, note, picture, place, left_at, real_at, source,
       status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting')`,
    gift.id,
    gift.visitor,
    gift.name,
    gift.kind,
    gift.note,
    gift.picture,
    gift.place,
    gift.at,
    gift.realAt,
    gift.source
  );
};

/**
 * Notes that a visitor tried to leave something that did not pass the check.
 * Nothing of what it was is kept: only that it happened, so that it counts
 * towards how many times that visitor may try in a day.
 */
export const addRefused = (
  sql: SqlStorage,
  refused: Pick<NewGift, "id" | "visitor" | "kind" | "at" | "realAt" | "source">
): void => {
  sql.exec(
    `INSERT INTO gifts (
       id, visitor, name, kind, left_at, real_at, source, status, outcome,
       told_at
     ) VALUES (?, ?, '', ?, ?, ?, ?, 'judged', 'unfit', ?)`,
    refused.id,
    refused.visitor,
    refused.kind,
    refused.at,
    refused.realAt,
    refused.source,
    refused.at
  );
};

const count = (sql: SqlStorage, query: string, ...values: unknown[]): number =>
  sql.exec<{ total: number }>(query, ...values).one().total;

/** How many things one visitor has left, or tried to, since a real time. */
export const triedBy = (
  sql: SqlStorage,
  visitor: string,
  sinceRealAt: number
): number =>
  count(
    sql,
    "SELECT COUNT(*) AS total FROM gifts WHERE visitor = ? AND real_at >= ?",
    visitor,
    sinceRealAt
  );

/**
 * A try that was turned away at the door. It was judged without ever being
 * found, as nothing else is but a gift an admin took off the island before
 * Bigfish got to it, and that one was left.
 */
const TURNED_AWAY =
  "status = 'judged' AND found_at IS NULL AND removed_at IS NULL";

/**
 * How many things one visitor has left since a real time. A try that was
 * turned away at the door left nothing, so it is not one of them.
 */
export const leftBy = (
  sql: SqlStorage,
  visitor: string,
  sinceRealAt: number
): number =>
  count(
    sql,
    `SELECT COUNT(*) AS total FROM gifts
     WHERE visitor = ? AND real_at >= ? AND NOT (${TURNED_AWAY})`,
    visitor,
    sinceRealAt
  );

/**
 * How many things have been left from one address, or tried, on the day its
 * mark is for. A mark is for one day, so the day needs no naming here.
 */
export const triedFrom = (sql: SqlStorage, source: string): number =>
  count(sql, "SELECT COUNT(*) AS total FROM gifts WHERE source = ?", source);

/** How many things have been left from one address on the day its mark is for. */
export const leftFrom = (sql: SqlStorage, source: string): number =>
  count(
    sql,
    `SELECT COUNT(*) AS total FROM gifts
     WHERE source = ? AND NOT (${TURNED_AWAY})`,
    source
  );

/**
 * Forgets where everything left before a real time was sent from. A mark is
 * counted by for the day it is for, and is of no use to anyone after it.
 */
export const forgetSources = (sql: SqlStorage, beforeRealAt: number): void => {
  sql.exec(
    "UPDATE gifts SET source = NULL WHERE source IS NOT NULL AND real_at < ?",
    beforeRealAt
  );
};

/** How many things have ever been left, or tried. */
export const giftCount = (sql: SqlStorage): number =>
  count(sql, "SELECT COUNT(*) AS total FROM gifts");

/**
 * How many gifts Bigfish has not looked at yet, whether they are still in the
 * letterbox or Bigfish has taken them out of it.
 */
export const unseenCount = (sql: SqlStorage): number =>
  count(sql, "SELECT COUNT(*) AS total FROM gifts WHERE status != 'judged'");

/**
 * A gift is in the letterbox until Bigfish takes it out, and when that was is
 * kept as when it was found. So one that is waiting and was never found is
 * still in there.
 */
const IN_LETTERBOX = "status = 'waiting' AND found_at IS NULL";

/** How many gifts are in the letterbox. */
export const inLetterbox = (sql: SqlStorage): number =>
  count(sql, `SELECT COUNT(*) AS total FROM gifts WHERE ${IN_LETTERBOX}`);

/**
 * Takes everything out of the letterbox, for Bigfish to look at one at a time,
 * and says how many things there were.
 */
export const emptyLetterbox = (sql: SqlStorage, at: number): number =>
  sql.exec(`UPDATE gifts SET found_at = ? WHERE ${IN_LETTERBOX}`, at)
    .rowsWritten;

/**
 * The gift Bigfish has had out of the letterbox longest and not yet looked
 * at, if there is one. One that could not be looked at a moment ago is left
 * alone for a while first.
 */
export const nextToLookAt = (
  sql: SqlStorage,
  at: number,
  retryAfterMs: number
): Found | null =>
  sql
    .exec<Found>(
      `SELECT id, name, kind, note, picture, place FROM gifts
       WHERE status = 'waiting' AND found_at IS NOT NULL
         AND (tried_at IS NULL OR tried_at <= ?)
       ORDER BY left_at LIMIT 1`,
      at - retryAfterMs
    )
    .toArray()[0] ?? null;

/** Notes that a gift is being looked at. */
export const beginJudging = (sql: SqlStorage, id: string, at: number): void => {
  sql.exec(
    `UPDATE gifts
     SET status = 'judging', attempts = attempts + 1, tried_at = ?,
         found_at = COALESCE(found_at, ?)
     WHERE id = ?`,
    at,
    at,
    id
  );
};

export interface JudgingEnd {
  ms: number;
  realAt: number;
  /** What went wrong, if the gift could not be judged. */
  error: string | null;
  /** Null if it could not be judged this time. */
  judged: Judged | null;
  spend: Spend | null;
  /** How many tries a gift gets before it is given up on. */
  attempts: number;
}

/**
 * Notes how looking at a gift went, and so what became of it. One that
 * could not be judged goes back to waiting, to be looked at another time,
 * until its tries run out: then it is lost. What each try cost is added to
 * what the tries before it cost.
 */
export const endJudging = (
  sql: SqlStorage,
  id: string,
  end: JudgingEnd
): void => {
  const [row] = sql
    .exec<{ attempts: number }>("SELECT attempts FROM gifts WHERE id = ?", id)
    .toArray();

  const spent = (row?.attempts ?? 0) >= end.attempts;
  const fate: GiftFate | null = end.judged?.outcome ?? (spent ? "lost" : null);
  const [, input, cached, output, reasoning, dollars] = spendColumns(end.spend);
  sql.exec(
    `UPDATE gifts
     SET status = ?, outcome = ?, caption = ?, ms = ?, error = ?,
         judged_real_at = ?, model = COALESCE(?, model),
         input_tokens = input_tokens + ?, cached_tokens = cached_tokens + ?,
         output_tokens = output_tokens + ?,
         reasoning_tokens = reasoning_tokens + ?, dollars = dollars + ?
     WHERE id = ?`,
    fate === null ? "waiting" : "judged",
    fate,
    end.judged?.caption ?? null,
    end.ms,
    end.error,
    end.realAt,
    end.spend?.model ?? null,
    input,
    cached,
    output,
    reasoning,
    dollars,
    id
  );
};

/**
 * Puts back any gift that was being looked at. It is called when the server
 * starts, by which time whatever was looking has gone. The try is not
 * counted against the gift, which did nothing wrong.
 */
export const abandonJudging = (sql: SqlStorage): void => {
  sql.exec(
    `UPDATE gifts SET status = 'waiting', attempts = MAX(attempts - 1, 0)
     WHERE status = 'judging'`
  );
};

/** Notes that a gift's picture is no longer kept anywhere. */
export const forgetPicture = (sql: SqlStorage, id: string): void => {
  sql.exec("UPDATE gifts SET picture = NULL WHERE id = ?", id);
};

/**
 * Makes a gift that has just been written down a try that was turned away
 * at the door, as when its picture could not be put away. Nothing of what it
 * was is kept but where its picture would be, which stays until the picture
 * is known to have gone.
 */
export const turnAway = (sql: SqlStorage, id: string, at: number): void => {
  sql.exec(
    `UPDATE gifts
     SET name = '', note = NULL, status = 'judged', outcome = 'unfit',
         told_at = ?
     WHERE id = ?`,
    at,
    id
  );
};

// oxlint-disable-next-line typescript/consistent-type-definitions
type PictureRow = { id: string; picture: string };

/**
 * The pictures still kept of gifts that will never be shown: those Bigfish let
 * go of, those that were lost, and those that were turned away or taken off
 * the island. Each is deleted as soon as that is so, and its gift forgets it
 * then. One that is still here could not be deleted at the time.
 */
export const unshownPictures = (sql: SqlStorage): PictureRow[] =>
  sql
    .exec<PictureRow>(
      `SELECT id, picture FROM gifts
       WHERE picture IS NOT NULL AND status = 'judged' AND outcome != 'kept'`
    )
    .toArray();

/** Gifts that have been judged and not yet told, in the order found. */
export const untoldGifts = (sql: SqlStorage): Opened[] =>
  sql
    .exec<Opened>(
      `SELECT id, name, kind, note, place, outcome, caption FROM gifts
       WHERE status = 'judged' AND told_at IS NULL ORDER BY found_at, left_at`
    )
    .toArray();

/**
 * Every gift Bigfish has been told of with a name on it, oldest first. One an
 * admin took off the island has no name left, so it is not among them.
 */
export const toldBefore = (sql: SqlStorage): Earlier[] =>
  sql
    .exec<Earlier>(
      `SELECT name, kind, outcome, told_at FROM gifts
       WHERE told_at IS NOT NULL AND name != ''
         AND outcome IN ('kept', 'gone', 'food')
       ORDER BY told_at, rowid`
    )
    .toArray();

/**
 * Notes that Bigfish and viewers have been told of a gift, and keeps what they
 * were told. The line is kept with the gift's ID, so that it can be found
 * again by the gift.
 */
export const markGiftTold = (
  sql: SqlStorage,
  id: string,
  news: WorldEvent
): void => {
  sql.exec(
    "INSERT INTO events (at, kind, text, gift) VALUES (?, ?, ?, ?)",
    news.at,
    news.kind,
    news.text,
    id
  );
  sql.exec("UPDATE gifts SET told_at = ? WHERE id = ?", news.at, id);
};

// oxlint-disable-next-line typescript/consistent-type-definitions
type ToldRow = { at: number; kind: WorldEventKind; text: string };

/** What has been told of a gift, oldest first. */
export const toldOfGift = (sql: SqlStorage, id: string): WorldEvent[] =>
  sql
    .exec<ToldRow>(
      "SELECT at, kind, text FROM events WHERE gift = ? ORDER BY id",
      id
    )
    .toArray();

const ADMIN_COLUMNS = `id, name, kind, note, caption, picture, place, real_at,
  status, outcome, found_at, told_at, removed_at`;

/** The latest things left, or tried, whatever became of them. */
export const latestGifts = (sql: SqlStorage, limit: number): AdminRow[] =>
  sql
    .exec<AdminRow>(
      `SELECT ${ADMIN_COLUMNS} FROM gifts
       ORDER BY real_at DESC, rowid DESC LIMIT ?`,
      limit
    )
    .toArray();

/**
 * Whether a row is a try that was turned away at the door, as `TURNED_AWAY`
 * has it. Nothing of such a try is on the island.
 */
export const wasTurnedAway = (row: AdminRow): boolean =>
  row.status === "judged" && row.found_at === null && row.removed_at === null;

export const giftById = (sql: SqlStorage, id: string): AdminRow | null =>
  sql
    .exec<AdminRow>(`SELECT ${ADMIN_COLUMNS} FROM gifts WHERE id = ?`, id)
    .toArray()[0] ?? null;

/**
 * Takes a gift off the island for good. It is left as one that was turned
 * away at the door is: nothing of what it was is kept, only that it was
 * left, so that it still counts towards what its visitor may leave and what
 * looking at it cost. What was told of it goes too. Where its picture is
 * stays until the picture itself has been deleted.
 */
export const removeGift = (
  sql: SqlStorage,
  id: string,
  at: number,
  realAt: number
): void => {
  sql.exec(
    `UPDATE gifts
     SET name = '', note = NULL, caption = NULL, status = 'judged',
         outcome = 'unfit', told_at = COALESCE(told_at, ?), removed_at = ?
     WHERE id = ?`,
    at,
    realAt,
    id
  );
  sql.exec("DELETE FROM events WHERE gift = ?", id);
};

// oxlint-disable-next-line typescript/consistent-type-definitions
type MapRow = { id: string; place: PlaceId; kind: GiftKind };

/**
 * The gifts to draw on the map: every one still in the letterbox, and the
 * last few Bigfish kept, where they were found.
 */
export const giftsOnMap = (sql: SqlStorage, kept: number): GiftOnMap[] => [
  ...sql
    .exec<MapRow>(
      `SELECT id, place, kind FROM gifts
       WHERE ${IN_LETTERBOX} ORDER BY left_at`
    )
    .toArray()
    .map((row) => ({ ...row, state: "waiting" as const })),
  ...sql
    .exec<MapRow>(
      `SELECT id, place, kind FROM gifts
       WHERE outcome = 'kept' AND told_at IS NOT NULL
       ORDER BY told_at DESC LIMIT ?`,
      kept
    )
    .toArray()
    .map((row) => ({ ...row, state: "kept" as const })),
];

/** What Bigfish has kept, newest first. Only what has been told is shown. */
export const keptGifts = (sql: SqlStorage, limit: number): KeptRow[] =>
  sql
    .exec<KeptRow>(
      `SELECT id, name, kind, note, caption, place, told_at FROM gifts
       WHERE outcome = 'kept' AND told_at IS NOT NULL
       ORDER BY told_at DESC LIMIT ?`,
      limit
    )
    .toArray();

/**
 * Where the picture Bigfish kept is, by its key in the bucket. Null unless the
 * gift is a picture that was kept and has been told, so that nothing can be
 * seen before it has been looked at.
 */
export const shownPicture = (sql: SqlStorage, id: string): string | null =>
  sql
    .exec<{ picture: string }>(
      `SELECT picture FROM gifts
       WHERE id = ? AND outcome = 'kept' AND told_at IS NOT NULL
         AND picture IS NOT NULL`,
      id
    )
    .toArray()[0]?.picture ?? null;

export const giftsOf = (
  sql: SqlStorage,
  visitor: string,
  limit: number
): OwnRow[] =>
  sql
    .exec<OwnRow>(
      `SELECT id, kind, place, real_at, outcome, told_at FROM gifts
       WHERE visitor = ? ORDER BY real_at DESC, rowid DESC LIMIT ?`,
      visitor,
      limit
    )
    .toArray();
