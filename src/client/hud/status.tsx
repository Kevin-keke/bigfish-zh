import { CloudRain, Sun, ThermometerSun, Wind } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { Activity } from "../../world/activities.ts";
import { formatClock } from "../../world/clock.ts";
import type { DayPhase } from "../../world/clock.ts";
import {
  describeDoing,
  describeWaking,
  describeWeather,
} from "../../world/describe.ts";
import type { Weather } from "../../world/weather.ts";
import { hrefFor } from "../routes.ts";
import { ICON, PAPER } from "./surface.ts";
import { Tip } from "./tip.tsx";
import { isForBrowser } from "./use-panel.ts";

const SKIES: Readonly<Record<Weather, LucideIcon>> = {
  breezy: Wind,
  clear: Sun,
  hot: ThermometerSun,
  rain: CloudRain,
};

/** The skies with something shining in them. */
const SHINING: ReadonlySet<Weather> = new Set<Weather>(["clear", "hot"]);

/**
 * The three short rays by the clock, drawn on the same grid as its head,
 * which is 52 across. They fan out from the bite in its upper right.
 */
const RAYS: readonly (readonly [number, number, number, number])[] = [
  [51.5, -0.4, 53.6, -9.2],
  [57.2, 2.3, 62.6, -4.9],
  [61.5, 7.1, 69.3, 2.6],
];

/** How big the picture in the clock's head is, as a share of the head. */
const SKY = "size-[calc(var(--head)*0.6)] -translate-x-[4%] translate-y-[4%]";

/**
 * How big the moon is, as a share of the head. Its picture is cut close
 * about it, so it is two thirds of the way across the head: a crescent is
 * mostly gap, and at the size of the others it looked lost in there.
 */
const MOON = "size-[calc(var(--head)*0.74)]";

/**
 * The moon as a plain crescent with its horns towards the bite in the
 * clock. It is a circle with a smaller one cut out of its upper right.
 */
const Crescent = () => (
  <svg
    className={`fill-ink stroke-ink ${MOON}`}
    strokeLinejoin="round"
    strokeWidth="1.4"
    viewBox="1 3 20 20"
  >
    <path d="M9.29 4.164A9 9 0 1 0 19.836 14.71 7.6 7.6 0 0 1 9.29 4.164Z" />
  </svg>
);

interface TimeProps {
  /** The moment on the island, in world time. */
  now: number;
  weather: Weather;
  phase: DayPhase;
}

/**
 * The time on Bigfish's clock, with the sky as the picture in its head: the
 * weather, or the moon on a clear night. A sky with something shining in it
 * gets three rays beside it.
 */
export const Time = ({ now, weather, phase }: TimeProps) => {
  const moonlit = weather === "clear" && phase === "night";
  const Icon = SKIES[weather];

  return (
    <div className="group relative">
      <p className="clock text-ink text-xl/7 font-bold whitespace-nowrap tabular-nums max-sm:text-lg/7">
        <span
          aria-hidden="true"
          className="grid size-(--head) shrink-0 place-items-center"
        >
          {moonlit ? (
            <Crescent />
          ) : (
            // The sun is printed solid, like the moon, and the rest in outline.
            <Icon
              className={`data-solid:fill-ink ${SKY} ${ICON}`}
              data-solid={weather === "clear" ? "" : undefined}
            />
          )}
        </span>
        <span className="translate-y-[calc((var(--head)-var(--slip))/2-var(--lift))] pr-4 pl-1">
          <span className="sr-only">岛上的时间是 </span>
          {formatClock(now)}
          <span className="sr-only">。天气是{describeWeather(weather)}。</span>
        </span>
      </p>
      {SHINING.has(weather) ? (
        <svg
          aria-hidden="true"
          className="stroke-wheat pointer-events-none absolute top-0 left-0 size-11 overflow-visible fill-none sm:size-13"
          strokeLinecap="round"
          strokeWidth="3.8"
          viewBox="0 0 52 52"
        >
          {RAYS.map(([fromX, fromY, toX, toY]) => (
            <line key={fromX} x1={fromX} x2={toX} y1={fromY} y2={toY} />
          ))}
        </svg>
      ) : null}
      <Tip side="below">{describeWeather(weather)}</Tip>
    </div>
  );
};

interface DoingProps {
  activity: Activity;
}

/** What Bigfish is doing right now, such as "Walking to the Shed". */
export const Doing = ({ activity }: DoingProps) => (
  <p
    className={`paper-slip px-5 py-2 text-center text-xl/7 font-bold text-balance max-sm:text-lg/7 ${PAPER}`}
  >
    {describeDoing(activity)}
  </p>
);

interface AsleepProps {
  activity: Activity;
  /** The moment on the island, in world time. */
  now: number;
  /** How fast the island's clock runs: 1 unless it has been sped up. */
  clockScale: number;
  /** Opens the diary over the island. Null while the diary is open. */
  onDiary: (() => void) | null;
}

/**
 * What goes under what Bigfish is doing while Bigfish is asleep, when there is
 * nothing to watch: how long until Bigfish wakes, and the way to what Bigfish
 * did with the day. It is nothing at all while Bigfish is up.
 */
export const Asleep = ({ activity, now, clockScale, onDiary }: AsleepProps) => {
  const waking = describeWaking(activity, now, clockScale);

  if (activity.kind !== "sleeping" || (waking === null && onDiary === null)) {
    return null;
  }

  return (
    <p
      className={`paper-slip px-4 py-1.5 text-center text-base/6 font-semibold text-balance sm:text-sm/6 ${PAPER}`}
    >
      {/* On a narrow screen each has a line of its own. */}
      {waking === null ? null : (
        <span className="max-sm:block">{waking}. </span>
      )}
      {onDiary === null ? null : (
        <a
          className="decoration-ink/50 hover:decoration-ink focus-visible:outline-ink rounded-sm underline decoration-2 underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2"
          href={hrefFor("diary")}
          onClick={(event) => {
            if (isForBrowser(event)) {
              return;
            }

            event.preventDefault();
            onDiary();
          }}
        >
          读今天的日记
        </a>
      )}
    </p>
  );
};
