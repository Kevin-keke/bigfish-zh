import {
  describeBusy,
  describeIsland,
  describeSpent,
  describeState,
  describeTick,
  describeTurn,
  describeWatch,
  describeX,
  describeXDay,
  describeXTrouble,
  dollars,
} from "../../src/client/admin/words.ts";
import { MENTIONS_ASKED } from "../../src/server/x.ts";
import type {
  AdminGift,
  AdminGifts,
  AdminPage,
  GiftState,
  LookBack,
} from "../../src/world/admin.ts";
import { isPlaceId, PLACES } from "../../src/world/map.ts";

/**
 * How the admin commands say what they found, in lines for a terminal. They
 * are written to be read by a person or by an assistant working for one.
 */

/** What a report needs to know that is not in the answer it reports. */
export interface Layout {
  /** The address of the Bigfish that answered. */
  origin: string;
  /** The time zone to give real times in. The machine's own, if not given. */
  zone?: string;
}

/**
 * A real time, as a date and a time of day. It is put together by hand:
 * what goes between the date and the time is each runtime's to choose, and
 * Node and Bun do not choose the same.
 */
const when = (realAt: number, layout: Layout): string => {
  const parts = new Map(
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      month: "short",
      timeZone: layout.zone,
    })
      .formatToParts(realAt)
      .map((part) => [part.type, part.value])
  );

  const part = (name: Intl.DateTimeFormatPartTypes): string =>
    parts.get(name) ?? "";

  return `${part("day")} ${part("month")}, ${part("hour")}:${part("minute")}`;
};

const STATES: ReadonlyMap<GiftState, string> = new Map([
  ["waiting", "Waiting to be found"],
  ["judging", "Being looked at"],
  ["kept", "Kept"],
  ["gone", "Let go"],
  ["food", "Food, sent back"],
  ["unfit", "Judged unfit"],
  ["lost", "Lost before it was looked at"],
  ["refused", "Refused at the door"],
  ["removed", "Removed by an admin"],
]);

/** What a gift is and who left it where, as far as that is still known. */
const describeGift = (gift: AdminGift): string => {
  const from = gift.from === "" ? "" : ` from ${gift.from}`;

  const at =
    gift.place !== null && isPlaceId(gift.place)
      ? ` at ${PLACES[gift.place].name}`
      : "";

  return `a ${gift.kind}${from}${at}`;
};

/** What a gift says or shows, if anything of it is kept. */
const wordsOf = (gift: AdminGift): string[] => [
  ...(gift.note === null ? [] : [`“${gift.note}”`]),
  ...(gift.caption === null ? [] : [`It shows: ${gift.caption}`]),
];

/** Where anyone can see a picture Bigfish kept. */
const pictureOf = (gift: AdminGift, layout: Layout): string[] =>
  gift.shown && gift.pictured
    ? [`${layout.origin}/api/gifts/${gift.id}.jpg`]
    : [];

const INDENT = "  ";

const reportGift = (gift: AdminGift, layout: Layout): string => {
  const state = STATES.get(gift.state) ?? gift.state;
  const seen = gift.shown ? ", on the gifts page for anyone to see" : "";

  return [
    `${state}: ${describeGift(gift)}, left ${when(gift.leftAt, layout)}${seen}`,
    ...[...wordsOf(gift), ...pictureOf(gift, layout), `ID ${gift.id}`].map(
      (line) => `${INDENT}${line}`
    ),
  ].join("\n");
};

/** The latest gifts, newest first, each with the ID to remove it by. */
export const reportGifts = (answer: AdminGifts, layout: Layout): string => {
  if (answer.gifts.length === 0) {
    return `Nothing has been left at ${layout.origin}.`;
  }

  const count =
    answer.gifts.length === answer.total
      ? `All ${answer.total}`
      : `The latest ${answer.gifts.length} of ${answer.total}`;

  return [
    `${count} left at ${layout.origin}, newest first:`,
    ...answer.gifts.map((gift) => reportGift(gift, layout)),
  ].join("\n\n");
};

/** How much of the diary went with a gift. */
const goneFromDiary = (lines: number): string => {
  if (lines === 0) {
    return "Nothing in the diary told of it.";
  }

  return lines === 1
    ? "The line that told of it went from the diary."
    : `The ${lines} lines that told of it went from the diary.`;
};

/** A gift that has just been removed, as it was, and what went with it. */
export const reportRemoval = (
  gift: AdminGift,
  lines: number,
  layout: Layout
): string => {
  const state = (STATES.get(gift.state) ?? gift.state).toLowerCase();

  return [
    `Removed from ${layout.origin}: ${describeGift(gift)}. It was ${state}.`,
    ...wordsOf(gift).map((line) => `${INDENT}${line}`),
    goneFromDiary(lines),
  ].join("\n");
};

/**
 * What a look back will read, for a Bigfish that has agreed to one: between
 * which real times, how much at most, and what becomes of it.
 */
export const reportLookBack = (
  { from, until }: Extract<LookBack, { ok: true }>,
  layout: Layout
): string =>
  [
    `${layout.origin} will read what was written to Bigfish on X between ${when(from, layout)} and ${when(until, layout)}, when it was signed in.`,
    `It asks X the next time it looks, for the ${MENTIONS_ASKED} written last in that time at most. Each is checked and judged as anything written to Bigfish is, and what is kept is told to Bigfish.`,
    "The status shows what has been read from X today, and what is waiting for an answer.",
  ].join("\n");

/**
 * How Bigfish is getting on at X, for a Bigfish that is set up to have a name
 * there. One that is not has nothing to say of it.
 */
const reportX = ({ now, x }: AdminPage): string[] => {
  if (x === undefined || x.handle === null) {
    return [];
  }

  const trouble = describeXTrouble(x, now);

  return [
    `X: ${describeX(x, now)} ${describeXDay(x)}`,
    ...(trouble === null ? [] : [`Trouble at X: ${trouble}`]),
  ];
};

/** How Bigfish is doing, in a few lines. */
export const reportStatus = (page: AdminPage, layout: Layout): string => {
  const { island, loop, models, money, now } = page;

  const failures =
    loop.failures === 0 ? [] : [`Turns failed in a row: ${loop.failures}`];

  return [
    `Bigfish at ${layout.origin}`,
    describeState(page),
    `Island time: ${describeIsland(island)}, clock at ${island.clockScale}×`,
    `Doing: ${island.doing}`,
    `Mind: ${models.mind}, ${loop.turns} turns so far`,
    `Last tick: ${describeTick(page)}`,
    `Last turn: ${describeTurn(loop.lastTurn, now)}`,
    ...failures,
    `Under way now: ${describeBusy(loop.busy)}`,
    `Watch: ${describeWatch(page)}`,
    ...reportX(page),
    `Spent today: ${describeSpent(money)}, until ${when(money.dayEndsAt, layout)}`,
    `Spent ever: ${dollars(money.ever)}`,
  ].join("\n");
};
