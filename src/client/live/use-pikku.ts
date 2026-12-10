import { useAgent } from "agents/react";
import { useCallback, useRef, useState } from "react";

import { CLOCK_MESSAGE, CREATURE_NAME } from "../../world/viewer.ts";
import type { ClockMessage, ViewerState } from "../../world/viewer.ts";
import type { ClockSync } from "./clock-sync.ts";
import { worldNow } from "./clock-sync.ts";

export interface Live {
  /**
   * The latest the server has told us, or null until it has sent both the
   * world and its clock. Nothing is worked out from this device's own idea
   * of the time.
   */
  state: ViewerState | null;
  connected: boolean;
  /** The world time right now. Safe to call as often as every frame. */
  getNow: () => number;
}

const isClockMessage = (value: unknown): value is ClockMessage =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  value.type === CLOCK_MESSAGE &&
  "now" in value &&
  typeof value.now === "number";

const isText = (data: unknown): data is string => typeof data === "string";

const readClock = (data: string): ClockMessage | null => {
  try {
    const parsed: unknown = JSON.parse(data);

    return isClockMessage(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * Watches Bigfish's world. The connection is read-only: the server sends its
 * state and its clock, and nothing sent from here can change either.
 */
export const useBigfish = (): Live => {
  const [connected, setConnected] = useState(false);
  const [synced, setSynced] = useState(false);
  const sync = useRef<ClockSync | null>(null);
  const clockScale = useRef(1);

  const agent = useAgent<ViewerState | null>({
    agent: "CreatureAgent",
    name: CREATURE_NAME,
    onClose: () => {
      setConnected(false);
    },
    onMessage: (message) => {
      const clock = isText(message.data) ? readClock(message.data) : null;

      if (clock) {
        sync.current = { heardAt: Date.now(), serverNow: clock.now };
        setSynced(true);
      }
    },
    onOpen: () => {
      setConnected(true);
    },
    onStateUpdate: (state) => {
      if (state) {
        clockScale.current = state.clockScale;
      }
    },
  });

  const getNow = useCallback(
    () => worldNow(sync.current, clockScale.current, Date.now()),
    []
  );

  return { connected, getNow, state: synced ? (agent.state ?? null) : null };
};
