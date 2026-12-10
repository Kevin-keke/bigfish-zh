import { useCallback, useMemo } from "react";

import type { Activity, ActivityKind } from "../../world/activities.ts";
import { outAt } from "../../world/activities.ts";
import {
  DAY_MS,
  HOUR,
  MINUTE,
  WAKE_HOUR,
  dayStartAt,
} from "../../world/clock.ts";
import { placeOf } from "../../world/describe.ts";
import { LETTERBOX_PLACE } from "../../world/gifts.ts";
import type { LandmarkId } from "../../world/landmarks.ts";
import {
  LANDMARKS,
  LANDMARK_IDS,
  walkDuration,
} from "../../world/landmarks.ts";
import type { PlaceId } from "../../world/map.ts";
import { PLACE_IDS, findRoute } from "../../world/map.ts";
import { MOON_PHASES } from "../../world/moon.ts";
import type { ViewerState } from "../../world/viewer.ts";
import type { Weather } from "../../world/weather.ts";
import { weatherAt } from "../../world/weather.ts";
import { MONTHS } from "../../world/year.ts";
import { SoundSwitch } from "../hud/sound-switch.tsx";
import { Overhead } from "../hud/thought.tsx";
import type { Shown } from "../hud/thought.tsx";
import { IslandScene } from "../scene/island-scene.tsx";
import type { SeaSky } from "../scene/island-scene.tsx";
import type { Tier } from "../scene/quality.ts";
import { PageHeading } from "../shell.tsx";

/**
 * A page for looking at the island while building it. It is only there in
 * development. It shows the scene with Bigfish doing any one thing, at any
 * hour and in any weather, with no world behind it.
 */

const TIERS: readonly Tier[] = ["full", "lean", "plain"];

const KINDS: readonly ActivityKind[] = [
  "idle",
  "walking",
  "waiting",
  "thinking",
  "inspecting",
  "wandering",
  "watching",
  "browsing",
  "posting",
  "making",
  "sleeping",
  "nap",
  "eat",
  "drink",
  "tinker",
  "listen",
  "gaze",
  "greet",
  "paddle",
];

const WEATHERS: readonly Weather[] = ["clear", "breezy", "rain", "hot"];

/** Some day long after the island's clock began, so no time is negative. */
const SOME_DAY = dayStartAt(DAY_MS * 20_000);
const HOURS_PER_DAY = 24;
const SEEDS_TRIED = 2000;
const MS_PER_SECOND = 1000;

/** When the page was opened. Each look at the studio loads it afresh. */
const OPENED = Date.now();

const oneOf = <T extends string>(
  options: readonly T[],
  value: string | null,
  otherwise: T
): T => options.find((option) => option === value) ?? otherwise;

const numberOr = (value: string | null, otherwise: number): number => {
  const parsed = value === null || value === "" ? Number.NaN : Number(value);

  return Number.isFinite(parsed) ? parsed : otherwise;
};

/** The moment on the island's clock when it is a given hour. */
const momentAt = (hour: number): number => {
  const sinceWaking = (hour - WAKE_HOUR + HOURS_PER_DAY) % HOURS_PER_DAY;

  return SOME_DAY + sinceWaking * HOUR;
};

/**
 * A world whose weather at a moment is the one asked for, where there is
 * one. No world is hot by night, and a world's weather turns as the hours
 * go by, so the scene is held to what was asked for as well.
 */
const seedFor = (weather: Weather, at: number): number => {
  for (let seed = 1; seed < SEEDS_TRIED; seed += 1) {
    if (weatherAt(at, seed) === weather) {
      return seed;
    }
  }

  return 1;
};

/** The world's own tide or moon at the moment shown, whatever it is. */
const OWN = "own";

/** How high the sea is held for each tide that can be asked for. */
const TIDES = {
  high: 0.6,
  highest: 1,
  low: -0.6,
  lowest: -1,
  middle: 0,
} as const;

const TIDE_NAMES = [OWN, "lowest", "low", "middle", "high", "highest"] as const;
const MOON_NAMES = [OWN, ...MOON_PHASES] as const;

/** The months of the year by number, from 1 for January. */
const MONTH_NAMES = [
  OWN,
  ...Array.from({ length: MONTHS }, (_, month) => String(month + 1)),
];

const TURN = Math.PI * 2;

/**
 * What to hold the scene at: the weather, which is always asked for, and
 * the sea and the moon where either was.
 */
const heldFor = (
  weather: Weather,
  tide: (typeof TIDE_NAMES)[number],
  moon: (typeof MOON_NAMES)[number]
): SeaSky => {
  const held: SeaSky = { weather };

  if (tide !== OWN) {
    held.tide = TIDES[tide];
  }

  if (moon !== OWN) {
    const age = MOON_PHASES.indexOf(moon) / MOON_PHASES.length;
    held.moon = { lit: (1 - Math.cos(age * TURN)) / 2, waxing: age < 1 / 2 };
  }

  return held;
};

/** The month asked for by its number, from 0 for January, if one was. */
const monthAsked = (value: string | null): number | null => {
  const month = MONTH_NAMES.indexOf(value ?? OWN);

  return month > 0 ? month - 1 : null;
};

interface Setting {
  doing: ActivityKind;
  place: PlaceId;
  to: PlaceId;
  /** The landmark Bigfish is out at, or is walking out to, if any. */
  landmark: LandmarkId | null;
  /** Something for Bigfish to be thinking, to see the bubble with. */
  thought: string | null;
  /** Something for Bigfish to have said out loud, to see that bubble with. */
  said: string | null;
  hour: number;
  weather: Weather;
  /** The tide and the moon to hold the scene at, or the world's own. */
  tide: (typeof TIDE_NAMES)[number];
  moon: (typeof MOON_NAMES)[number];
  /** The month to hold the year at, from 0 for January, or the world's own. */
  month: number | null;
  /** How far into what Bigfish is doing to begin, in seconds. */
  since: number;
  /** How many times faster than life time passes. */
  speed: number;
  swing: number;
  tip: number;
  zoom: number;
  /** Whether a few things have been left at the place. */
  gifts: boolean;
  /** How much work goes into each frame. */
  tier: Tier;
}

/** A bubble to hold up over Bigfish, with words asked for in the address. */
const bubbleOf = (text: string | null): Shown | null =>
  text === null ? null : { id: text, open: true, text };

const readSetting = (search: string): Setting => {
  const asked = new URLSearchParams(search);

  return {
    doing: oneOf(KINDS, asked.get("doing"), "idle"),
    hour: numberOr(asked.get("hour"), 10),
    gifts: asked.get("gifts") === "on",
    landmark: LANDMARK_IDS.find((id) => id === asked.get("landmark")) ?? null,
    month: monthAsked(asked.get("month")),
    moon: oneOf(MOON_NAMES, asked.get("moon"), OWN),
    tide: oneOf(TIDE_NAMES, asked.get("tide"), OWN),
    tier: oneOf(TIERS, asked.get("tier"), "full"),
    place: oneOf(PLACE_IDS, asked.get("place"), "jetty"),
    since: numberOr(asked.get("since"), 60),
    said: asked.get("said"),
    thought: asked.get("thought"),
    speed: numberOr(asked.get("speed"), 1),
    swing: numberOr(asked.get("swing"), 0),
    tip: numberOr(asked.get("tip"), 0),
    to: oneOf(PLACE_IDS, asked.get("to"), "cafe"),
    weather: oneOf(WEATHERS, asked.get("weather"), "clear"),
    zoom: numberOr(asked.get("zoom"), 1),
  };
};

const activityFor = (setting: Setting, start: number): Activity => {
  const { landmark } = setting;

  // With a landmark named, a walk is the walk out to it from its place.
  if (setting.doing === "walking" && landmark !== null) {
    const walk = { landmark, route: [LANDMARKS[landmark].near] };

    return {
      ...walk,
      endsAt: start + walkDuration(walk),
      kind: "walking",
      placeId: LANDMARKS[landmark].near,
      startedAt: start,
    };
  }

  if (setting.doing === "walking") {
    const route = findRoute(setting.place, setting.to);

    return {
      endsAt: start + walkDuration({ route }),
      kind: "walking",
      placeId: setting.place,
      route,
      startedAt: start,
    };
  }

  return outAt(
    {
      endsAt: setting.doing === "idle" ? null : start + 20 * MINUTE,
      kind: setting.doing,
      placeId: landmark === null ? setting.place : LANDMARKS[landmark].near,
      startedAt: start,
    },
    landmark
  );
};

const FIELD = "flex flex-col gap-1 text-sm/6 font-medium text-stone-700";

const INPUT =
  "rounded-lg bg-white px-2 py-1 text-sm/6 font-normal text-stone-950 outline -outline-offset-1 outline-stone-950/15";

interface ChoiceProps {
  label: string;
  name: string;
  options: readonly string[];
  value: string;
}

const Choice = ({ label, name, options, value }: ChoiceProps) => (
  <label className={FIELD}>
    {label}
    <select className={INPUT} defaultValue={value} name={name}>
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  </label>
);

interface AmountProps {
  label: string;
  name: string;
  value: number;
}

const Amount = ({ label, name, value }: AmountProps) => (
  <label className={FIELD}>
    {label}
    <input
      className={`${INPUT} w-24`}
      defaultValue={value}
      name={name}
      step="any"
      type="number"
    />
  </label>
);

export const Studio = () => {
  const setting = useMemo(() => readSetting(window.location.search), []);
  const start = momentAt(setting.hour);

  const state = useMemo((): ViewerState => {
    const seed = seedFor(setting.weather, start);

    return {
      clockScale: setting.speed,
      creature: {
        activity: activityFor(setting, start),
        at: start,
        bornAt: start - DAY_MS,
        moodBump: 0,
        needs: {
          belly: 0.8,
          comfort: 0.8,
          social: 0.8,
          curiosity: 0.8,
          rest: 0.8,
        },
      },
      events: [],
      gifts: setting.gifts
        ? [
            { id: "a", kind: "note", place: LETTERBOX_PLACE, state: "waiting" },
            {
              id: "b",
              kind: "picture",
              place: LETTERBOX_PLACE,
              state: "waiting",
            },
            { id: "c", kind: "note", place: setting.place, state: "kept" },
            { id: "d", kind: "picture", place: setting.place, state: "kept" },
          ]
        : [],
      said: null,
      seed,
      thought: setting.thought,
    };
  }, [setting, start]);

  const held = useMemo(
    () => heldFor(setting.weather, setting.tide, setting.moon),
    [setting.weather, setting.tide, setting.moon]
  );

  const getNow = useCallback(
    () =>
      start +
      setting.since * MS_PER_SECOND +
      (Date.now() - OPENED) * setting.speed,
    [setting, start]
  );

  return (
    <>
      <div className="aspect-4/3 overflow-hidden rounded-[min(2vw,16px)] outline -outline-offset-1 outline-stone-950/10 sm:aspect-video lg:aspect-21/9">
        <IslandScene
          activePlace={placeOf(state.creature.activity).id}
          getNow={getNow}
          held={held}
          month={setting.month ?? undefined}
          overhead={
            setting.thought === null && setting.said === null ? null : (
              <Overhead
                said={bubbleOf(setting.said)}
                thought={bubbleOf(setting.thought)}
              />
            )
          }
          shot={{ swing: setting.swing, tip: setting.tip, zoom: setting.zoom }}
          state={state}
          tier={setting.tier}
        />
      </div>
      <PageHeading title="Studio">
        The island with Bigfish doing one thing, for looking at while building
        it. This page is not part of the site.
      </PageHeading>
      <form className="flex flex-wrap items-end gap-4" method="get">
        <Choice
          label="Doing"
          name="doing"
          options={KINDS}
          value={setting.doing}
        />
        <Choice
          label="At"
          name="place"
          options={PLACE_IDS}
          value={setting.place}
        />
        <Choice
          label="Walking to"
          name="to"
          options={PLACE_IDS}
          value={setting.to}
        />
        <Choice
          label="Landmark"
          name="landmark"
          options={["none", ...LANDMARK_IDS]}
          value={setting.landmark ?? "none"}
        />
        <Choice
          label="Weather"
          name="weather"
          options={WEATHERS}
          value={setting.weather}
        />
        <Choice
          label="Tide"
          name="tide"
          options={TIDE_NAMES}
          value={setting.tide}
        />
        <Choice
          label="Moon"
          name="moon"
          options={MOON_NAMES}
          value={setting.moon}
        />
        <Choice
          label="Month"
          name="month"
          options={MONTH_NAMES}
          value={setting.month === null ? OWN : String(setting.month + 1)}
        />
        <Amount label="Hour" name="hour" value={setting.hour} />
        <Amount label="Seconds in" name="since" value={setting.since} />
        <Amount label="Speed" name="speed" value={setting.speed} />
        <Amount label="Swing" name="swing" value={setting.swing} />
        <Amount label="Tip" name="tip" value={setting.tip} />
        <Amount label="Zoom" name="zoom" value={setting.zoom} />
        <Choice label="Tier" name="tier" options={TIERS} value={setting.tier} />
        <label className="flex items-center gap-2 pb-1.5 text-sm/6 font-medium text-stone-700">
          <input defaultChecked={setting.gifts} name="gifts" type="checkbox" />
          Gifts
        </label>
        <button
          className="rounded-full bg-stone-950 px-4 py-1.5 text-sm/6 font-medium text-white"
          type="submit"
        >
          Show
        </button>
        <SoundSwitch />
      </form>
    </>
  );
};
