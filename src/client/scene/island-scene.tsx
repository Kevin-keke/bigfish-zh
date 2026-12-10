import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { hourOfDay } from "../../world/clock.ts";
import { advanceCreature } from "../../world/creature.ts";
import type { PlaceId } from "../../world/map.ts";
import { PLACES, PLACE_IDS } from "../../world/map.ts";
import { moonAt } from "../../world/moon.ts";
import { tideAt } from "../../world/tide.ts";
import type { ViewerState } from "../../world/viewer.ts";
import { weatherAt } from "../../world/weather.ts";
import type { Weather } from "../../world/weather.ts";
import { monthAt, yearOf } from "../../world/year.ts";
import { hear } from "../sound/sound.ts";
import { ferryAt } from "./ferry.ts";
import { follow } from "./follow.ts";
import type { Drawn } from "./follow.ts";
import { describeGifts } from "./gifts.ts";
import { mixFor } from "./hearing.ts";
import type { MoonFace } from "./light.ts";
import { smoothstep } from "./maths.ts";
import { hang } from "./overhead.ts";
import { QUALITIES, below, createPace, tierFor } from "./quality.ts";
import type { Tier } from "./quality.ts";
import { createTuner, rangeFor, startingSharpness } from "./sharpness.ts";
import type { Tuner } from "./sharpness.ts";
import { createStage } from "./stage.ts";
import type { Stage } from "./stage.ts";
import { stage as stageBigfish } from "./staging.ts";

/** Where the camera starts off, away from where it would be left alone. */
export interface Shot {
  /** How far round it is swung, and how far up it is tipped, in degrees. */
  swing: number;
  tip: number;
  /** How many times further away it is than usual. */
  zoom: number;
}

/**
 * The sea and the sky held as they are asked for, whatever the hour. It is
 * for looking at the island while building it: a world's own tide, moon and
 * weather come from its clock.
 */
export interface SeaSky {
  /** How high the tide is, from -1 to 1. */
  tide?: number;
  moon?: MoonFace;
  weather?: Weather;
}

/**
 * The tide, the moon and the weather at a moment: a world's own, or what is
 * asked for.
 */
const seaSkyAt = (
  now: number,
  seed: number,
  held: SeaSky | undefined
): Required<SeaSky> => ({
  moon: held?.moon ?? moonAt(now),
  tide: held?.tide ?? tideAt(now, seed).level,
  weather: held?.weather ?? weatherAt(now, seed),
});

interface IslandSceneProps {
  state: ViewerState;
  getNow: () => number;
  /** The place Bigfish is at or heading for, which is picked out by name. */
  activePlace?: PlaceId;
  shot?: Shot;
  held?: SeaSky;
  /**
   * A month to hold the island's year at, with 0 for January. It is for
   * looking at the island while building it: a world's own comes from its
   * clock.
   */
  month?: number;
  /** How much work goes into each frame. Left out, the device decides. */
  tier?: Tier;
  /**
   * Whether the scene is the whole page. If it is, there is nothing behind
   * it to scroll, so a wheel and a finger both move the camera.
   */
  whole?: boolean;
  /** What hangs in the air over Bigfish's head, such as a thought. */
  overhead?: ReactNode;
  /**
   * How many pixels down the right-hand side are covered by something, so
   * that Bigfish can be kept out from behind it.
   */
  covered?: number;
}

/** Where this device starts, before any frame has been timed. */
const startingTier = (): Tier =>
  tierFor({
    cores: navigator.hardwareConcurrency || 4,
    touch: window.matchMedia("(pointer: coarse)").matches,
  });

/** A place's name as a label: "the Leafy Patch" becomes "Leafy Patch". */
const labelFor = (name: string): string => name.replace(/^the /u, "");

const LABELS = PLACE_IDS.map((id) => ({ id, name: labelFor(PLACES[id].name) }));

/** How many of its own pixels the screen has for each one of the page's. */
const screenSharpness = (): number => window.devicePixelRatio || 1;

/**
 * Starts a picture off at a sharpness its size suggests it can afford.
 * `lower` is the level it can be stepped down to, if there is one.
 */
const tunerFor = (
  element: HTMLCanvasElement,
  tier: Tier,
  lower: Tier | null
): Tuner => {
  const range = rangeFor(screenSharpness(), QUALITIES[tier].sharpness);

  return createTuner(
    range,
    startingSharpness(element.clientWidth, element.clientHeight, range),
    lower !== null
  );
};

/** How far back the camera is as the names of the places come into view. */
const NAMES_FROM = 28;
const NAMES_BY = 52;

/** How far above a place its name is hung, in metres. */
const NAME_LIFT = 3;
const PERCENT = 100;

/** Hangs each place's name over the place, once the camera is far enough. */
const hangNames = (list: HTMLUListElement, built: Stage): void => {
  for (const [index, id] of PLACE_IDS.entries()) {
    const item = list.children[index];

    if (item instanceof HTMLElement) {
      const seen = built.see(PLACES[id], NAME_LIFT);

      const clear = seen.inView
        ? smoothstep((seen.distance - NAMES_FROM) / (NAMES_BY - NAMES_FROM))
        : 0;

      const shown = String(clear);

      // A name that stays hidden is left where it is: moving it would have
      // the page laid out again every frame for nothing.
      if (clear > 0 || item.style.opacity !== shown) {
        item.style.opacity = shown;
        item.style.left = `${seen.x * PERCENT}%`;
        item.style.top = `${seen.y * PERCENT}%`;
      }
    }
  }
};

/**
 * Keeps the picture a canvas has just drawn on the one under it. A canvas
 * that is made afresh, for less work or a new month, is empty for the
 * second or so its island takes to build, and this is what is seen
 * through it until then. It has to be asked for as soon as the frame is
 * drawn: a canvas gives its picture up once the frame has been shown.
 */
const keepStill = (
  still: HTMLCanvasElement | null,
  drawn: HTMLCanvasElement
): void => {
  if (still) {
    still.width = drawn.width;
    still.height = drawn.height;
    still.getContext("2d")?.drawImage(drawn, 0, 0);
  }
};

/** Lets go of the picture kept, once there is a new one over it. */
const dropStill = (still: HTMLCanvasElement | null): void => {
  if (still && still.width > 0) {
    still.width = 0;
    still.height = 0;
  }
};

/** How much of the top of the picture the page keeps for its own things. */
const TAKEN = 64;

/** Keeps what hangs over Bigfish's head over Bigfish's head. */
const hangOverhead = (holder: HTMLElement, built: Stage): void => {
  const frame = holder.parentElement;

  if (!frame) {
    return;
  }

  const seen = built.overhead();

  const hung = hang({
    across: frame.clientWidth,
    height: holder.offsetHeight,
    taken: TAKEN,
    width: holder.offsetWidth,
    x: seen.x * frame.clientWidth,
    y: seen.y * frame.clientHeight,
  });

  holder.style.visibility = seen.ahead ? "visible" : "hidden";
  holder.style.transform = `translate(${hung.left}px, ${hung.top}px) translate(-50%, -100%)`;
  holder.style.setProperty("--tail", `${hung.tail}px`);
};

const DEGREES = Math.PI / 180;

/** How often what can be heard catches up with the picture, in seconds. */
const LISTENS_EVERY = 0.2;

const MS_PER_SECOND = 1000;

/** A frame is never taken to be longer than this, however late it comes. */
const LONGEST_FRAME = 0.1;

/** How far the camera swings for each pixel it is dragged, in radians. */
const SWING_PER_PIXEL = 0.006;
const TIP_PER_PIXEL = 0.004;

/** How much a pinch on a trackpad, and a turn of a wheel, move it. */
const ZOOM_PER_PINCH = 0.01;
const ZOOM_PER_WHEEL = 0.0016;

interface Held {
  x: number;
  y: number;
}

const apart = (fingers: ReadonlyMap<number, Held>): number => {
  const [first, second] = [...fingers.values()];

  return first && second
    ? Math.hypot(first.x - second.x, first.y - second.y)
    : 0;
};

/**
 * Follows fingers or a mouse on the picture. One swings the camera round,
 * and two moving together or apart move it in and out.
 */
const followDrags = (
  element: HTMLCanvasElement,
  held: Stage,
  whole: boolean
): (() => void) => {
  const fingers = new Map<number, Held>();

  const down = (event: PointerEvent): void => {
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    element.setPointerCapture(event.pointerId);
  };

  const move = (event: PointerEvent): void => {
    const last = fingers.get(event.pointerId);

    if (!last) {
      return;
    }

    const before = apart(fingers);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (fingers.size === 1) {
      held.rig.swing(
        (event.clientX - last.x) * SWING_PER_PIXEL,
        (event.clientY - last.y) * TIP_PER_PIXEL
      );

      return;
    }

    const after = apart(fingers);

    if (before > 0 && after > 0) {
      held.rig.zoom(before / after);
    }
  };

  const up = (event: PointerEvent): void => {
    fingers.delete(event.pointerId);
  };

  // A pinch on a trackpad arrives as a wheel with the control key held. A
  // plain wheel is left to scroll the page, unless there is no page to scroll.
  const wheel = (event: WheelEvent): void => {
    const pinch = event.ctrlKey || event.metaKey;

    if (pinch || whole) {
      event.preventDefault();
      held.rig.zoom(
        Math.exp(event.deltaY * (pinch ? ZOOM_PER_PINCH : ZOOM_PER_WHEEL))
      );
    }
  };

  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  element.addEventListener("wheel", wheel, { passive: false });

  return () => {
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    element.removeEventListener("wheel", wheel);
  };
};

/** Whether this browser can draw in three dimensions at all. */
const canDraw = (): boolean => {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
};

/**
 * The island, with Bigfish on it, drawn in three dimensions. It fills whatever
 * it is put in.
 */
export const IslandScene = ({
  state,
  getNow,
  activePlace,
  shot,
  held,
  month: heldMonth,
  tier: asked,
  whole = false,
  overhead,
  covered = 0,
}: IslandSceneProps) => {
  const [tier, setTier] = useState<Tier>(() => asked ?? startingTier());
  // What is in flower and in fruit is built into the scenery, so the stage
  // is made afresh when the island's calendar turns over a month.
  const [ownMonth, setOwnMonth] = useState(() => monthAt(getNow()));
  const month = heldMonth ?? ownMonth;
  const isHeld = heldMonth !== undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const names = useRef<HTMLUListElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const latest = useRef(state);
  const holding = useRef(held);
  const room = useRef(covered);
  const stage = useRef<Stage | null>(null);
  const able = useMemo(() => canDraw(), []);

  useEffect(() => {
    latest.current = state;
  }, [state]);

  useEffect(() => {
    holding.current = held;
  }, [held]);

  useEffect(() => {
    room.current = covered;
    stage.current?.makeRoom(covered);
  }, [covered]);

  useEffect(() => {
    const element = canvas.current;

    if (!element) {
      return;
    }

    const built = createStage(element, tier, yearOf(month));
    const pace = createPace();
    // A device that cannot keep up is given less to do, down to the plainest
    // level. A level that was asked for by name is kept to.
    const lower = asked ? null : below(tier);
    const tuner = tunerFor(element, tier, lower);
    built.sharpen(tuner.sharpness());
    stage.current = built;
    built.makeRoom(room.current);

    if (shot) {
      built.rig.swing(shot.swing * DEGREES, shot.tip * DEGREES);
      built.rig.zoom(shot.zoom);
      built.rig.hold();
    }

    const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");

    // A picture of a new size costs something new, and so may one on a
    // tab that has been away, so both have it timed again. Neither says
    // the device is slow, however late the frames around it come.
    const timeAgain = (): void => {
      tuner.again(performance.now() / MS_PER_SECOND);
      pace.again();
    };

    const resizes = new ResizeObserver(() => {
      built.resize();
      timeAgain();
    });

    document.addEventListener("visibilitychange", timeAgain);
    resizes.observe(element);
    built.resize();
    const stopFollowing = followDrags(element, built, whole);

    let frame = 0;
    let screen = screenSharpness();
    let before: number | null = null;
    let drawn: Drawn | null = null;
    let listened = Number.NEGATIVE_INFINITY;
    let turned: number | null = null;
    // Whether this canvas is on its way out, with its last picture kept
    // under it for the one that takes its place.
    let leaving = false;

    const leave = (): void => {
      keepStill(still.current, element);
      leaving = true;
    };

    // A page dragged to another screen, or zoomed, has a new number of the
    // screen's pixels to each of its own, and nothing says so. What the
    // picture may be drawn with is worked out again for it.
    const followScreen = (seconds: number): void => {
      if (screenSharpness() === screen) {
        return;
      }

      screen = screenSharpness();
      built.sharpen(
        tuner.allow(rangeFor(screen, QUALITIES[tier].sharpness), seconds)
      );
    };

    const draw = (time: number): void => {
      frame = requestAnimationFrame(draw);
      const took = before === null ? 0 : (time - before) / MS_PER_SECOND;
      const elapsed = Math.min(LONGEST_FRAME, took);
      before = time;
      // The canvas is made afresh for the level below, as how a canvas
      // draws is settled only once.
      let less = lower !== null && pace.tooSlow(took);

      tuner.frame(took, time / MS_PER_SECOND);
      followScreen(time / MS_PER_SECOND);
      const now = getNow();
      const { creature, gifts, seed } = latest.current;
      const current = advanceCreature(creature, now, seed).creature;
      const hour = hourOfDay(now);
      const seaSky = seaSkyAt(now, seed, holding.current);
      const { weather } = seaSky;

      const pikku = follow(
        drawn,
        stageBigfish(current, now, weather === "rain", seaSky.tide),
        now
      );

      drawn = { at: pikku.at, when: now };
      built.render(
        {
          // Read afresh each frame, as it can be changed while the page is up.
          calm: stillness.matches,
          ferry: ferryAt(current.activity, now),
          gifts: gifts ?? [],
          ...seaSky,
          hour,
          pikku,
        },
        time / MS_PER_SECOND,
        elapsed
      );

      if (tuner.due(time / MS_PER_SECOND)) {
        const change = tuner.timed(built.time(), time / MS_PER_SECOND);

        if (change && "sharpness" in change) {
          built.sharpen(change.sharpness);
        }

        less ||= change !== null && "lower" in change;
      }

      if (lower && less) {
        leave();
        setTier(lower);
      }

      // The picture kept from the canvas before this one has been drawn
      // over by now.
      if (!leaving) {
        dropStill(still.current);
      }

      if (time / MS_PER_SECOND - listened > LISTENS_EVERY) {
        listened = time / MS_PER_SECOND;
        // The month is looked at as seldom, and nearly always is the same.
        const thisMonth = monthAt(now);

        // A month that is held stays, whatever the clock's own turns to,
        // so there is no canvas on its way to take this one's place.
        if (turned !== null && thisMonth !== turned && !isHeld) {
          leave();
        }

        turned = thisMonth;
        setOwnMonth(thisMonth);
        // What Bigfish is busy with is heard once Bigfish has got to it, and
        // not on the way over.
        const doing = pikku.stance === "walking" ? null : pikku.kind;

        hear(
          mixFor({
            ...built.ear(),
            browsing: doing === "browsing",
            eating: doing === "eat",
            hour,
            radio: doing === "listen",
            weather,
            writing: doing === "posting",
          })
        );
      }

      if (names.current) {
        hangNames(names.current, built);
      }

      if (over.current) {
        hangOverhead(over.current, built);
      }
    };

    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      resizes.disconnect();
      document.removeEventListener("visibilitychange", timeAgain);
      stopFollowing();
      built.dispose();
      stage.current = null;
    };
  }, [asked, getNow, isHeld, month, shot, tier, whole]);

  const gifts = describeGifts(state.gifts ?? []);

  if (!able) {
    return (
      <p className="grid size-full place-items-center bg-sky-100 p-6 text-center text-base/7 text-pretty text-stone-700 sm:text-sm/6">
        This browser cannot draw the island. Everything else here still says
        what Bigfish is up to.
      </p>
    );
  }

  return (
    <div className="relative size-full overflow-hidden bg-sky-200">
      <canvas
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
        height={0}
        ref={still}
        width={0}
      />
      <canvas
        className="relative block size-full cursor-grab not-data-whole:touch-pan-y active:cursor-grabbing data-whole:touch-none"
        data-whole={whole ? "" : undefined}
        key={`${tier} ${month}`}
        ref={canvas}
      >
        The island, with Bigfish on it.
      </canvas>
      <ul className="pointer-events-none absolute inset-0" ref={names}>
        {LABELS.map((label) => (
          <li
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90 px-2.5 py-0.5 text-sm font-medium whitespace-nowrap text-stone-700 opacity-0 shadow-sm ring-1 ring-stone-950/5 data-active:bg-stone-900 data-active:text-white data-active:shadow-none"
            data-active={label.id === activePlace ? "" : undefined}
            key={label.id}
          >
            {label.name}
          </li>
        ))}
      </ul>
      {overhead === undefined ? null : (
        <div
          className="pointer-events-none invisible absolute top-0 left-0 will-change-transform"
          ref={over}
        >
          {overhead}
        </div>
      )}
      {gifts.length > 0 ? (
        <ul aria-label="Gifts on the island" className="sr-only">
          {gifts.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
