import type { GiftFate, GiftKind } from "../../world/gifts.ts";
import { NOTE_MAX_LENGTH } from "../../world/gifts.ts";
import { PLACES } from "../../world/map.ts";
import type { GiftRefusal, KeptGift, OwnGift } from "../../world/pages.ts";

/** What a visitor is told when something cannot be left, and why. */
export const REFUSALS: Readonly<Record<GiftRefusal, string>> = {
  closed: "Bigfish 现在不收礼物。",
  empty: `纸条需要写点内容，且不能超过 ${NOTE_MAX_LENGTH} 个字符。`,
  full: "邮箱满了，要等 Bigfish 取走之后才行。稍后再试。",
  limit: "现在不能再从这里留东西了。过一天再试。",
  person: "确认你是真人的验证没通过。请再试。",
  picture: "那张图片用不了。换一张试试。",
  unfit: "那样东西不能留在岛上。",
};

/** How much more a note has room for, in a few words. */
export const describeRoom = (left: number): string =>
  left === 1 ? "还能写 1 个字符" : `还能写 ${left} 个字符`;

/**
 * What stands in place of a visitor's own gifts when there are none to
 * list: that there are none, only once the island has said so.
 */
export const NOTHING_OWN = {
  failed: "你留下的东西现在无法查看。",
  loading: "正在查看\u2026",
  missing: "你留下的东西现在无法查看。",
  ready: "你还没有留下任何东西。",
} as const;

/** What a visitor is told once something of theirs is in the letterbox. */
export const describeArrival = ({ kind, place }: OwnGift): string => {
  const where = place === null ? "小岛" : PLACES[place].name;

  return `${nameOfKind(kind)}已经放进${where}的邮箱。Bigfish 下次回家醒来时会看。`;
};

const FATES: Readonly<Record<GiftFate, string>> = {
  food: "它被送回了渡轮。只收纸条和图片，不收吃的。",
  gone: "Bigfish 看了一眼，就把它放走了。",
  kept: "Bigfish 把它留了下来。",
  lost: "风在 Bigfish 来得及看之前就把它吹走了。",
  unfit: "它不能留在岛上。",
};

export const nameOfKind = (kind: GiftKind): string =>
  kind === "note" ? "一张纸条" : "一张图片";

/** What has become of one of a visitor's own gifts, in a line. */
export const describeOwn = (gift: OwnGift): string => {
  if (gift.fate !== null || gift.place === null) {
    return FATES[gift.fate ?? "unfit"];
  }

  return `它被放进了${PLACES[gift.place].name}的邮箱。Bigfish 还没有看过它。`;
};

/** Who left something Bigfish kept, and where Bigfish found it. */
export const describeKept = (gift: KeptGift): string =>
  `来自 ${gift.from}，在${PLACES[gift.place].name}被找到`;

/** How many more things a visitor may leave today, in a few words. */
export const describeLeft = (left: number): string => {
  if (left === 0) {
    return "今天没有了";
  }

  return left === 1 ? "今天还能留一件" : `今天还能留 ${left} 件`;
};

/** How many gifts are in the letterbox, in a sentence. */
export const describeWaiting = (waiting: number): string => {
  if (waiting === 0) {
    return "邮箱现在是空的。";
  }

  return waiting === 1
    ? "邮箱里有一件礼物，正等着 Bigfish 来看。"
    : `邮箱里有 ${waiting} 件礼物，正等着 Bigfish 来看。`;
};
