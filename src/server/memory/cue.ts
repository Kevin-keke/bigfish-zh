import { LANDMARKS } from "../../world/landmarks.ts";
import { PLACES } from "../../world/map.ts";
import { tellBigfish } from "../../world/world.ts";
import type { Observation, Remembered } from "../mind/observation.ts";
import type { MemoryState } from "./memory.ts";
import { firmest, recall } from "./memory.ts";
import type { QuestionState } from "./questions.ts";
import { bringUp, carriedOf } from "./questions.ts";

/** How many memories one moment may bring to mind. */
const RECALLED_AT_ONCE = 2;

/** How many memories a mind starting afresh is reminded of. */
const KNOWN_AT_ONCE = 6;

/**
 * What is going on, in words a memory might share: where Bigfish is, what can
 * be done there, the weather, the tide where it can be seen, and the latest
 * news. Out at a landmark it is the landmark, where there is nothing to be
 * done.
 */
export const cueOf = (observation: Observation): string =>
  [
    ...(observation.landmark === null
      ? [PLACES[observation.place].name, observation.use.kind]
      : [LANDMARKS[observation.landmark].name]),
    observation.weather,
    ...(observation.tide === null ? [] : [`${observation.tide} tide`]),
    ...observation.news.map(tellBigfish),
  ].join(". ");

/** A need at or above this is not pressing. */
const QUIET_ABOVE = 0.5;

/**
 * Whether nothing is pressing: no need is low, and nothing has happened
 * since Bigfish last looked but what Bigfish did. A quiet moment is when a
 * question Bigfish carries has room to come back.
 */
export const isQuiet = (observation: Observation): boolean =>
  Math.min(...Object.values(observation.needs)) >= QUIET_ABOVE &&
  observation.news.every(
    (event) => event.kind === "finished" || event.kind === "arrived"
  );

/** How many of the questions Bigfish carries a new session is told. */
const WONDERS_AT_ONCE = 3;

/** What Bigfish wonders about that a moment brings back, and what is then told. */
export interface Wondering {
  state: QuestionState;
  remembered: Pick<Observation, "wondering" | "wonders">;
}

export const wonder = (
  state: QuestionState,
  observation: Observation
): Wondering => {
  const brought = bringUp(
    state,
    cueOf(observation),
    isQuiet(observation),
    observation.day
  );

  return {
    remembered: {
      wondering:
        brought.question === null
          ? null
          : { text: brought.question.text, view: brought.question.view },
      wonders: carriedOf(state)
        .slice(0, WONDERS_AT_ONCE)
        .map((question) => question.text),
    },
    state: brought.state,
  };
};

/** What an observation brings to mind, and memory as it is once it has. */
export interface Recollection {
  state: MemoryState;
  remembered: Remembered;
}

export const remember = (
  state: MemoryState,
  observation: Observation
): Recollection => {
  const found = recall(
    state,
    cueOf(observation),
    observation.day,
    RECALLED_AT_ONCE
  );

  return {
    remembered: {
      known: firmest(state, observation.day, KNOWN_AT_ONCE).map(
        (memory) => memory.text
      ),
      recalled: found.memories.map((memory) => memory.text),
    },
    state: found.state,
  };
};
