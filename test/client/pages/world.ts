import type { Activity } from "../../../src/world/activities.ts";
import { DAY_MS, HOUR, dayStartAt } from "../../../src/world/clock.ts";
import type { ViewerState } from "../../../src/world/viewer.ts";
import { createWorld } from "../../../src/world/world.ts";
import { openLine, sendClock, sendState } from "../agent-stand-in.ts";
import { settle } from "../page.ts";

/**
 * A world for the island's page to show, and the island's part in a visit:
 * taking the page's connection and sending its clock and its world.
 */

/** Ten in the morning on a day long after the island's clock began. */
export const MORNING = dayStartAt(DAY_MS * 20_000) + 4 * HOUR;

const SEED = 7;

/** The world as a viewer is sent it, with Bigfish pottering about at home. */
export const worldAt = (at: number): ViewerState => {
  const { creature, said, seed } = createWorld(SEED, at);

  return {
    clockScale: 1,
    creature,
    events: [],
    gifts: [],
    said,
    seed,
    thought: null,
  };
};

/** The same world with Bigfish doing something else. */
export const doing = (state: ViewerState, activity: Activity): ViewerState => ({
  ...state,
  creature: { ...state.creature, activity },
});

/** The island takes the page's connection, and sends its clock and world. */
export const found = async (state: ViewerState): Promise<void> => {
  await openLine();
  await sendClock(state.creature.at);
  await sendState(state);
  // The scene is fetched apart from the page, and is there a moment later.
  await settle();
};
