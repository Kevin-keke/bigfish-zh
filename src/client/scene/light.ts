import {
  LAMPS_OFF_FROM,
  LAMPS_ON_FROM,
  STARS_FROM,
  SUNRISE,
  SUNSET,
} from "../../world/daylight.ts";
import type { Weather } from "../../world/weather.ts";
import { mix, smoothstep } from "./maths.ts";
import type { Rgb } from "./palette.ts";
import { blend, hex, shade } from "./palette.ts";

/**
 * The light over the island at each hour on Bigfish's clock. There is one sun.
 * It rises in the east, crosses the south and sets in the west, and after
 * dark the moon stands in for it, brighter the more of it is lit. The rest
 * is the glow of the sky above
 * and of the ground below, which is most of the light there is: shadows on
 * the island are soft and pale, not black.
 */

export interface Light {
  /** The way to the sun, or to the moon after dark, as a unit vector. */
  towardsSun: readonly [number, number, number];
  /** The sun's own light, as it falls on something facing it. */
  sun: Rgb;
  /** The light from the sky above, and from the ground below. */
  sky: Rgb;
  bounce: Rgb;
  /** The colour of the sky overhead, and down at the horizon. */
  zenith: Rgb;
  horizon: Rgb;
  /** How brightly the lamps are lit, and how clear the stars are: 0 to 1. */
  lamps: number;
  stars: number;
  /** How much of a day it is: 1 while the sun is up, 0 under the moon. */
  day: number;
  /** The moon as it is tonight: how much of it is lit, and on which side. */
  moon: MoonFace;
  /** The way to where the moon is drawn in the sky, as a unit vector. */
  towardsMoon: readonly [number, number, number];
  /** How much of the moon shows: none of it by day, or through the rain. */
  moonShown: number;
  /** How thick the air is with mist, from 0 to 1. */
  mist: number;
}

/** As much of the moon as the scene needs to know. */
export interface MoonFace {
  /** How much of its face is lit, from 0 to 1. */
  lit: number;
  /** Whether it is growing towards full, which is which side of it is lit. */
  waxing: boolean;
}

/** A full moon, which is the brightest a night gets. */
export const FULL_MOON: MoonFace = { lit: 1, waxing: true };

interface Moment {
  hour: number;
  sun: Rgb;
  sky: Rgb;
  bounce: Rgb;
  zenith: Rgb;
  horizon: Rgb;
}

const DARK: Rgb = [0, 0, 0];

const NIGHT: Omit<Moment, "hour"> = {
  bounce: hex("#3A4370"),
  horizon: hex("#2B3A6B"),
  sky: hex("#4A5A8E"),
  sun: hex("#5A6C9E"),
  zenith: hex("#111B3D"),
};

const DAY: Omit<Moment, "hour"> = {
  bounce: hex("#B7A183"),
  horizon: hex("#A8D0F6"),
  sky: hex("#AFB9CA"),
  sun: shade(hex("#FFF1D8"), 0.98),
  zenith: hex("#4F92EC"),
};

/** The light at each hour it turns at. In between, it blends. */
const MOMENTS: readonly Moment[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.6, ...NIGHT },
  {
    bounce: hex("#5E5878"),
    horizon: hex("#E9A98F"),
    hour: 5.6,
    sky: hex("#8C86B8"),
    sun: DARK,
    zenith: hex("#3E4C8C"),
  },
  {
    bounce: hex("#8C7B6E"),
    horizon: hex("#F5CFAE"),
    hour: 6.6,
    sky: hex("#A9A1B2"),
    sun: shade(hex("#FFBE86"), 0.7),
    zenith: hex("#6E9BDC"),
  },
  { hour: 8, ...DAY },
  { hour: 16, ...DAY },
  {
    bounce: hex("#96826C"),
    horizon: hex("#F6D2A8"),
    hour: 17.6,
    sky: hex("#AFA9B2"),
    sun: shade(hex("#FFCF96"), 0.8),
    zenith: hex("#6A98DC"),
  },
  {
    bounce: hex("#66566E"),
    horizon: hex("#F09A7E"),
    hour: 19,
    sky: hex("#8F80A8"),
    sun: shade(hex("#FF8E58"), 0.55),
    zenith: hex("#4A5AA0"),
  },
  {
    bounce: hex("#3E4268"),
    horizon: hex("#4A4C82"),
    hour: 20.2,
    sky: hex("#5E669A"),
    sun: DARK,
    zenith: hex("#1E2A56"),
  },
  { hour: 21.4, ...NIGHT },
  { hour: 24, ...NIGHT },
];

const momentAt = (hour: number): Omit<Moment, "hour"> => {
  for (const [index, after] of MOMENTS.entries()) {
    const before = MOMENTS[index - 1];

    if (before && hour <= after.hour) {
      const amount = (hour - before.hour) / (after.hour - before.hour);

      return {
        bounce: blend(before.bounce, after.bounce, amount),
        horizon: blend(before.horizon, after.horizon, amount),
        sky: blend(before.sky, after.sky, amount),
        sun: blend(before.sun, after.sun, amount),
        zenith: blend(before.zenith, after.zenith, amount),
      };
    }
  }

  return NIGHT;
};

/** How high the sun climbs at noon. */
const NOON_HEIGHT = (58 / 180) * Math.PI;

/** The sun is never drawn lower than this, so shadows stay a sane length. */
const LOWEST = (9 / 180) * Math.PI;

/** Where the moon hangs: high in the north-west, all night. */
const MOON: readonly [number, number, number] = [-0.45, 0.72, -0.53];

/**
 * How high the moon is drawn, which is lower than its light comes from.
 * The camera looks along the ground, and a moon as high as its light would
 * never be in the picture.
 */
const MOON_DRAWN_AT = (9 / 180) * Math.PI;

/** Where the moon is drawn: the way its light comes from, but low. */
export const MOON_SEEN: readonly [number, number, number] = [
  (MOON[0] / Math.hypot(MOON[0], MOON[2])) * Math.cos(MOON_DRAWN_AT),
  Math.sin(MOON_DRAWN_AT),
  (MOON[2] / Math.hypot(MOON[0], MOON[2])) * Math.cos(MOON_DRAWN_AT),
];

const sunAt = (hour: number): readonly [number, number, number] => {
  const day = (hour - SUNRISE) / (SUNSET - SUNRISE);

  if (day <= 0 || day >= 1) {
    return MOON;
  }

  const height = Math.max(LOWEST, Math.sin(day * Math.PI) * NOON_HEIGHT);
  const round = day * Math.PI;

  return [
    Math.cos(height) * Math.cos(round),
    Math.sin(height),
    Math.cos(height) * Math.sin(round),
  ];
};

const RAIN_GREY = hex("#A9B4C2");
const RAIN_SKY = hex("#8E9BAD");

const underWeather = (
  moment: Omit<Moment, "hour">,
  weather: Weather
): Omit<Moment, "hour"> => {
  if (weather === "rain") {
    return {
      bounce: shade(moment.bounce, 0.86),
      horizon: blend(moment.horizon, shade(RAIN_GREY, 0.9), 0.75),
      sky: blend(shade(moment.sky, 0.9), shade(RAIN_GREY, 0.8), 0.4),
      sun: shade(moment.sun, 0.3),
      zenith: blend(moment.zenith, shade(RAIN_SKY, 0.8), 0.75),
    };
  }

  if (weather === "hot") {
    return {
      ...moment,
      horizon: blend(moment.horizon, hex("#F3E3C2"), 0.35),
      sun: shade(blend(moment.sun, hex("#5E4A2A"), 0.25), 1.2),
    };
  }

  return moment;
};

/** How many hours the lamps take to come up or go down. */
const LAMP_FADE_HOURS = 1.2;

/** How brightly the lamps are lit at an hour, from 0 to 1. */
export const lampGlowAt = (hour: number): number =>
  hour >= LAMPS_OFF_FROM && hour < LAMPS_ON_FROM
    ? 1 - smoothstep((hour - LAMPS_OFF_FROM) / LAMP_FADE_HOURS)
    : smoothstep(
        (hour >= LAMPS_ON_FROM ? hour - LAMPS_ON_FROM : LAMP_FADE_HOURS) /
          LAMP_FADE_HOURS
      );

/** The stars go over the last hour before the sun comes up. */
const STARS_UNTIL = SUNRISE - 1;

/** How brightly the stars show at an hour, from 0 to 1. */
const starsAt = (hour: number, weather: Weather): number => {
  if (weather === "rain") {
    return 0;
  }

  return hour >= STARS_UNTIL && hour < STARS_FROM
    ? 1 - smoothstep(hour - STARS_UNTIL)
    : smoothstep(mix(1, hour - STARS_FROM, hour >= STARS_FROM ? 1 : 0));
};

/** How much the air shimmers on a hot day: most in the early afternoon. */
export const heatAt = (hour: number): number =>
  smoothstep((hour - 9.5) / 3) * (1 - smoothstep((hour - 16.5) / 2.5));

/**
 * How strongly shafts of light show. They are strongest when the sun is
 * low, faint at noon and under the moon, and gone in the rain.
 */
export const shaftsAt = (hour: number, weather: Weather): number => {
  if (weather === "rain") {
    return 0;
  }

  const day = (hour - SUNRISE) / (SUNSET - SUNRISE);

  if (day <= 0 || day >= 1) {
    return 0.12;
  }

  const low = 1 - Math.sin(day * Math.PI);
  const up = smoothstep(day / 0.06) * smoothstep((1 - day) / 0.06);

  return up * (0.28 + 0.6 * low * low);
};

/** When the morning's mist is thickest, and how long it takes to lift. */
const MIST_AT = 6.1;
const MIST_GATHERS = 1.6;
const MIST_LIFTS = 2.6;

/**
 * How thick the air is with mist, from 0 to 1. It gathers before dawn and
 * the sun burns it off; rain brings its own.
 */
export const mistAt = (hour: number, weather: Weather): number => {
  if (weather === "rain") {
    return 0.6;
  }

  const morning =
    hour < MIST_AT
      ? smoothstep((hour - (MIST_AT - MIST_GATHERS)) / MIST_GATHERS)
      : 1 - smoothstep((hour - MIST_AT) / MIST_LIFTS);

  return morning * (weather === "hot" ? 0.4 : 1);
};

/** When the last of the day has gone, and when the first of it comes back. */
const NIGHT_FROM = 21.4;
const NIGHT_UNTIL = 4.6;

/** How long the light takes to go from day to night, in hours. */
const NIGHTFALL_HOURS = 1.2;

/** How much of the night it is at an hour, from 0 by day to 1 in the dark. */
const nightAt = (hour: number): number =>
  hour < SUNRISE
    ? 1 - smoothstep((hour - NIGHT_UNTIL) / (SUNRISE - NIGHT_UNTIL))
    : smoothstep((hour - (NIGHT_FROM - NIGHTFALL_HOURS)) / NIGHTFALL_HOURS);

/** How much of the moon's own light, and of the sky's, a dark moon leaves. */
const MOONLESS_BEAM = 0.25;
const MOONLESS_GLOW = 0.8;

/** A night's light under the moon there is: darker the less of it is lit. */
const underMoon = (
  moment: Omit<Moment, "hour">,
  hour: number,
  moon: MoonFace
): Omit<Moment, "hour"> => {
  const dimmed = nightAt(hour) * (1 - moon.lit);
  const glow = 1 - dimmed * (1 - MOONLESS_GLOW);

  return {
    ...moment,
    bounce: shade(moment.bounce, glow),
    sky: shade(moment.sky, glow),
    sun: shade(moment.sun, 1 - dimmed * (1 - MOONLESS_BEAM)),
  };
};

/** How much a full moon takes from the stars. */
const MOON_HIDES = 0.4;

/** The light at an hour on Bigfish's clock, in the given weather. */
export const lightAt = (
  hour: number,
  weather: Weather,
  moon: MoonFace = FULL_MOON
): Light => {
  const moment = underMoon(underWeather(momentAt(hour), weather), hour, moon);

  return {
    ...moment,
    day: hour > SUNRISE && hour < SUNSET ? 1 : 0,
    moon,
    moonShown: weather === "rain" ? 0 : nightAt(hour),
    lamps: lampGlowAt(hour),
    mist: mistAt(hour, weather),
    stars: starsAt(hour, weather) * (1 - MOON_HIDES * moon.lit),
    towardsMoon: MOON_SEEN,
    towardsSun: sunAt(hour),
  };
};
