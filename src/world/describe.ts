import type { Activity, ActivityKind } from "./activities.ts";
import type { AnimalKind } from "./animals.ts";
import { animalsAt } from "./animals.ts";
import { DAY_MS, describeSpan } from "./clock.ts";
import type { DayPhase } from "./clock.ts";
import { LANDMARKS } from "./landmarks.ts";
import type { Place } from "./map.ts";
import { PLACES } from "./map.ts";
import { sightOf } from "./sights.ts";
import { lookAbout, lookAround } from "./surroundings.ts";
import type { Weather } from "./weather.ts";
import { yearAt } from "./year.ts";

/** Plain-English descriptions of what Bigfish is doing, for people watching. */

/**
 * Says it of a place, of the animals that live there if it is of them, and of
 * the time of year the island is in.
 */
type Telling<T> = (place: string, animals: string, at: number) => T;

/**
 * What a meal is made of at a time of year: whatever the island is heaviest
 * with just then, so that the same kitchen turns out berry pie in summer and
 * gourd soup in autumn and orange toast in the cold.
 */
const fareAt = (at: number): string => {
  const year = yearAt(at);

  if (year.berries === "ripe") {
    return "莓果派";
  }

  if (year.gourds === "ripe") {
    return "南瓜浓汤";
  }

  return year.oranges === "ripe" ? "橙子吐司" : "热汤面";
};

const DOING: Readonly<Record<ActivityKind, Telling<string>>> = {
  browsing: (place) => `在${place}的旧电脑上查资料`,
  drink: (place) => `在${place}捧水喝`,
  eat: (place, _animals, at) => `在${place}做${fareAt(at)}`,
  gaze: (place) => `在${place}眺望风景`,
  greet: (place) => `在${place}看渡轮进港`,
  idle: (place) => `在${place}闲逛`,
  inspecting: (place) => `在${place}仔细打量着周围`,
  listen: (place) => `在${place}听收音机`,
  making: (place) => `在${place}的工作台上做东西`,
  nap: (place) => `在${place}打盹`,
  paddle: (place) => `在${place}的浅水里拍水`,
  posting: (place) => `在${place}用手机写东西`,
  sleeping: (place) => `在${place}酣睡`,
  tinker: (place) => `在${place}摆弄`,
  thinking: (place) => `在${place}坐着思考`,
  waiting: (place) => `在${place}安静地坐着`,
  walking: (place) => `正往${place}走去`,
  wandering: (place) => `在${place}四处溜达`,
  watching: (place, animals) => `在${place}看${animals}`,
};

const DID: Readonly<Record<ActivityKind, Telling<string | null>>> = {
  browsing: (place) => `Bigfish 从${place}的旧电脑前起身。`,
  drink: (place) => `Bigfish 在${place}喝了个够。`,
  eat: (place, _animals, at) =>
    `Bigfish 在${place}吃了${fareAt(at)}，吃得暖乎乎的。`,
  gaze: (place) => `Bigfish 在${place}眺望了风景。`,
  greet: (place) => `Bigfish 在${place}看了渡轮进港。`,
  idle: () => null,
  inspecting: (place) => `Bigfish 在${place}仔细打量了周围。`,
  listen: (place) => `Bigfish 在${place}听了收音机。`,
  making: (place) => `Bigfish 在${place}的工作台上放下了工具。`,
  nap: (place) => `Bigfish 在${place}打了个盹。`,
  paddle: (place) => `Bigfish 在${place}的浅水里拍过水。`,
  posting: (place) => `Bigfish 在${place}收起了手机。`,
  sleeping: () => "Bigfish 醒了过来。",
  tinker: (place) => `Bigfish 在${place}摆弄了一番。`,
  thinking: (place) => `Bigfish 在${place}坐着思考了很久。`,
  waiting: () => null,
  walking: (place) => `Bigfish 到达了${place}。`,
  wandering: (place) => `Bigfish 在${place}四处溜达了一圈。`,
  watching: (place, animals) => `Bigfish 在${place}和${animals}待在一起。`,
};

/** The place an activity is about: where it happens, or where a walk ends. */
export const placeOf = (activity: Activity): Place =>
  PLACES[activity.route?.at(-1) ?? activity.placeId];

/**
 * The name of where an activity is about: the landmark, for one out at a
 * landmark or walking out to one, and otherwise the place.
 */
const placeName = (activity: Activity): string =>
  activity.landmark === undefined
    ? placeOf(activity).name
    : LANDMARKS[activity.landmark].name;

/** What the animals beside a place are called, in a word or two. */
const ANIMAL_NAMES: Readonly<Record<AnimalKind, string>> = {
  birds: "鸟",
  fish: "鱼",
  frogs: "青蛙",
  rabbits: "兔子",
};

/** A word for the animals where an activity is, if it should need one. */
const animalsNear = (activity: Activity): string => {
  const kind = animalsAt(activity.placeId);

  return kind === null ? "小动物" : ANIMAL_NAMES[kind];
};

/**
 * What Bigfish is doing right now, such as "Walking to the Lookout". A walk
 * that is about to come across somewhere new does not say where it ends.
 */
export const describeDoing = (activity: Activity): string =>
  activity.finding
    ? `从${PLACES[activity.placeId].name}偏离小路溜达`
    : DOING[activity.kind](
        placeName(activity),
        animalsNear(activity),
        activity.startedAt
      );

/**
 * A sleep that is to last longer than this has no morning anyone can name:
 * Bigfish is being kept in bed until someone lets Bigfish up. A sleep is
 * half an hour, and the longest rest for want of money is far shorter than
 * this too: it ends at the first waking after the next day of spending
 * begins.
 */
const LONGEST_SLEEP_MS = 2 * DAY_MS;

/**
 * How long until a sleeping Bigfish wakes, for people watching, such as "Wakes
 * in 3 hours". The wait is the watcher's own, which is shorter than the
 * island's where the island's clock runs fast. Null if Bigfish is not asleep,
 * or is being kept in bed with no morning set.
 */
export const describeWaking = (
  activity: Activity,
  at: number,
  clockScale = 1
): string | null => {
  if (activity.kind !== "sleeping" || activity.endsAt === null) {
    return null;
  }

  const left = activity.endsAt - at;

  if (left <= 0 || left > LONGEST_SLEEP_MS) {
    return null;
  }

  return `再过 ${describeSpan(left / clockScale)} 醒来`;
};

/** What Bigfish just finished, or null if it isn't worth a mention. */
export const describeDone = (activity: Activity): string | null =>
  activity.finding
    ? `Bigfish 从${PLACES[activity.placeId].name}偏离小路，途中遇到了${placeName(activity)}。`
    : DID[activity.kind](
        placeName(activity),
        animalsNear(activity),
        activity.startedAt
      );

/**
 * What only Bigfish saw of a thing just finished: what the animals were up to
 * while Bigfish sat with them, what there was to see on having a look round
 * or a wander, or what it was that Bigfish came across. It is for Bigfish to
 * think about and is no part of what is written down, where a few lines
 * would be read over and over.
 */
export const describeSeen = (
  activity: Activity,
  seed: number
): string | null => {
  if (activity.kind === "inspecting") {
    return lookAround(activity, activity.startedAt, seed);
  }

  if (activity.kind === "wandering") {
    return lookAbout(activity.placeId, activity.startedAt, seed);
  }

  if (activity.finding && activity.landmark !== undefined) {
    return LANDMARKS[activity.landmark].blurb;
  }

  return activity.kind === "watching"
    ? sightOf(activity.placeId, activity.startedAt, seed)
    : null;
};

/** A word for each stretch of a feeling, with the lowest value it covers. */
type Scale = readonly (readonly [number, string])[];

const MOOD_WORDS: Scale = [
  [0.75, "兴高采烈"],
  [0.45, "愉快"],
  [0.15, "满足"],
  [-0.15, "有点低落"],
  [-0.5, "闷闷不乐"],
];

const ENERGY_WORDS: Scale = [
  [0.6, "精力充沛"],
  [0.25, "活泼"],
  [-0.15, "平稳"],
  [-0.5, "疲倦"],
];

const wordFor = (value: number, scale: Scale, lowest: string): string =>
  scale.find(([from]) => value >= from)?.[1] ?? lowest;

/** A word for a mood from -1 to 1, such as "Cheerful". */
export const describeMood = (mood: number): string =>
  wordFor(mood, MOOD_WORDS, "难过");

/** A word for an energy from -1 to 1, such as "Lively". */
export const describeEnergy = (energy: number): string =>
  wordFor(energy, ENERGY_WORDS, "筋疲力尽");

const WEATHER_WORDS: Readonly<Record<Weather, string>> = {
  breezy: "微风",
  clear: "晴朗",
  hot: "炎热",
  rain: "有雨",
};

/** A word for the weather, such as "Breezy". */
export const describeWeather = (weather: Weather): string =>
  WEATHER_WORDS[weather];

/** The weather and the time of day together, such as "Breezy afternoon". */
export const describeSky = (weather: Weather, phase: DayPhase): string =>
  `${WEATHER_WORDS[weather]} ${phase}`;
