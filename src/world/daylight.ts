import { hourOfDay } from "./clock.ts";

/**
 * The hours at which the island's light turns, on Bigfish's clock. They are
 * the same all year. Two things go by them and have to agree: the scene,
 * which draws the sun, the lamps, the stars and the animals at each hour,
 * and a look round, which tells Bigfish's mind how they are. So they are kept
 * here, in the world, and neither has hours of its own.
 *
 * They are not the six parts of a day in `clock.ts`. Those say how lively
 * Bigfish feels and whether it can be hot, and the island's evening is a long
 * one: the sun is still up for a while after the clock's night has begun.
 */

/** When the sun comes up, and when it goes down. */
export const SUNRISE = 5.6;
export const SUNSET = 20.2;

/** When the lamps begin to come on, ahead of the dark, and to go off. */
export const LAMPS_ON_FROM = 18.4;
export const LAMPS_OFF_FROM = 5.4;

/** When the stars begin to show. They are gone again by sunrise. */
export const STARS_FROM = 20;

/** When the animals that sleep begin to settle for the night, and to stir. */
export const SETTLE_FROM = 20;
export const STIR_FROM = 5.25;

/** Whether an hour is in a stretch of the day that runs over midnight. */
const isOvernight = (hour: number, from: number, until: number): boolean =>
  hour >= from || hour < until;

/** Whether the sun is down. */
export const isDark = (at: number): boolean =>
  isOvernight(hourOfDay(at), SUNSET, SUNRISE);

/** Whether the lamps are coming on while the sun is still up. */
export const areLampsComingOn = (at: number): boolean => {
  const hour = hourOfDay(at);

  return hour >= LAMPS_ON_FROM && hour < SUNSET;
};

/** Whether the animals that sleep have gone to ground. */
export const areSettled = (at: number): boolean =>
  isOvernight(hourOfDay(at), SETTLE_FROM, STIR_FROM);
