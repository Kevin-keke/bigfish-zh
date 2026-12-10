import type { GiftFate, GiftKind } from "./gifts.ts";
import type { PlaceId } from "./map.ts";
import type { WorldEventKind } from "./world.ts";

/**
 * What the pages beside the map are sent: the diary, what Bigfish remembers,
 * what Bigfish has made, who Bigfish is, and what visitors have left. Each is
 * asked for when its page is opened.
 */

/**
 * Something a thought had Bigfish start on: a thing to look up on the old
 * computer, or a thing to make at the workbench.
 */
export interface Errand {
  kind: "browse" | "make";
  /** What it was, in Bigfish's own words. */
  words: string;
}

/** One line of a day: a thought of Bigfish's, or something that happened. */
export interface DiaryEntry {
  at: number;
  kind: "thought" | WorldEventKind;
  text: string;
  /** Where Bigfish was when Bigfish thought it. Null for something that happened. */
  place: string | null;
  /** How Bigfish felt then, from -1 to 1. Null for something that happened. */
  mood: number | null;
  /**
   * The page it is about: the one read, for something Bigfish read on the web,
   * and the gallery, for something Bigfish made.
   */
  link: string | null;
  /**
   * What the thought had Bigfish sit down to look up, or set to work on. Null
   * for a thought that led to neither, and for something that happened.
   */
  errand: Errand | null;
}

export interface DiaryPage {
  /** The day of Bigfish's life these lines are from. */
  day: number;
  /** The day it is now. */
  today: number;
  /** Oldest first. */
  entries: DiaryEntry[];
}

/** A line Bigfish has added to who Bigfish is, or to what Bigfish knows. */
export interface NoteView {
  text: string;
  /** The day Bigfish added it. */
  madeOn: number;
}

/** A question Bigfish has asked and not settled, and how far along it is. */
export interface WonderView {
  /** The question, as Bigfish asked it. */
  text: string;
  /**
   * Asked once, come back to on another day, or come to with a view that is
   * being tried against the days.
   */
  stage: "passing" | "carried" | "leaning";
  /** What Bigfish thinks about it so far, once Bigfish thinks anything. */
  view: string | null;
  /** The day Bigfish first asked it. */
  askedOn: number;
}

/** Something Bigfish has come to think, and the question it began as. */
export interface SettledView {
  text: string;
  about: string;
  /** The day Bigfish came to think so. */
  heldSince: number;
}

/** Something Bigfish has been curious about. */
export interface CuriousView {
  /** A word or two. */
  subject: string;
  /** Whether it is one Bigfish keeps coming back to. */
  lasting: boolean;
}

export interface BrainPage {
  /** The persona Bigfish began with, which never changes. */
  persona: string;
  /** What Bigfish has been curious about, the keenest today first. */
  curious: CuriousView[];
  /** How Bigfish has changed since. */
  traits: NoteView[];
  /** What Bigfish has worked out. */
  skills: NoteView[];
  /** What Bigfish wonders about, the ones furthest along first. */
  wonders: WonderView[];
  /** What Bigfish has come to think. */
  views: SettledView[];
}

export interface MemoryView {
  id: string;
  /** A recent memory, which fades in days, or a lasting one. */
  tier: "short" | "long";
  text: string;
  /** How firmly it is held today, from 0 to 1. */
  strength: number;
  madeOn: number;
  /** On how many days it has come to mind. */
  recalls: number;
}

export interface MemoriesPage {
  today: number;
  /** How many memories of each kind there is room for. */
  slots: { short: number; long: number };
  /** Firmest first. */
  memories: MemoryView[];
}

/** Something a visitor left that Bigfish kept, as anyone may see it. */
export interface KeptGift {
  id: string;
  /** The name the visitor goes by. */
  from: string;
  kind: GiftKind;
  /** What a note says. Null for a picture. */
  note: string | null;
  /** What a picture shows, in a line. Null for a note. */
  caption: string | null;
  /** Where Bigfish found it. */
  place: PlaceId;
  /** The day of Bigfish's life it was found on. */
  day: number;
  at: number;
}

export interface GiftsPage {
  /** Whether anything can be left at the moment. */
  open: boolean;
  /** The public key for the check that a visitor is a person, when open. */
  siteKey: string | null;
  /** How many gifts are in the letterbox, for Bigfish to take out. */
  waiting: number;
  /** Newest first. */
  kept: KeptGift[];
}

/** One of a visitor's own gifts, as only that visitor is shown it. */
export interface OwnGift {
  id: string;
  kind: GiftKind;
  /**
   * Where the letterbox stands. Null for one that was turned away at the
   * door.
   */
  place: PlaceId | null;
  /** When it was left, in real time. */
  leftAt: number;
  /** What became of it, once Bigfish has come across it. Null until then. */
  fate: GiftFate | null;
}

export interface OwnGiftsPage {
  /** Newest first. */
  gifts: OwnGift[];
  /** How many more things this visitor may leave today. */
  left: number;
}

/**
 * Why something could not be left: gifts are closed, the visitor has left
 * all they may today, the island has all it can hold, there was nothing in
 * it, the picture could not be used, it did not pass the check for what is
 * fit, or the check that the visitor is a person did not pass.
 */
export type GiftRefusal =
  | "closed"
  | "limit"
  | "full"
  | "empty"
  | "picture"
  | "unfit"
  | "person";

export type GiftAnswer =
  | { ok: true; gift: OwnGift }
  | { ok: false; why: GiftRefusal };

/** One thing Bigfish made at the workbench, as it is shown to anyone. */
export interface MadeThing {
  id: number;
  /** What Bigfish called it. */
  title: string;
  /** One line saying what its picture shows. */
  shows: string;
  /** What Bigfish set out to make, in Bigfish's own words. */
  what: string;
  /** How big its picture is, in pixels. */
  width: number;
  height: number;
  /** The world time it was finished. */
  at: number;
  day: number;
}

export interface GalleryPage {
  /** The latest things Bigfish made, newest first. */
  things: MadeThing[];
  /** How many things Bigfish has made in all, which may be more than those. */
  total: number;
}
