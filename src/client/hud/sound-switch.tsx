import { Volume2, VolumeX } from "lucide-react";
import { useSyncExternalStore } from "react";

import { isOn, setSound, subscribe } from "../sound/sound.ts";
import { FOCUS, ICON, PAPER, PRESSED } from "./surface.ts";
import { Tip } from "./tip.tsx";

/**
 * Turns the island's sound on and off. It starts off: a page that makes a
 * noise without being asked is a page that gets shut.
 */
export const SoundSwitch = () => {
  const on = useSyncExternalStore(subscribe, isOn);
  const Icon = on ? Volume2 : VolumeX;

  return (
    <div className="group relative self-end sm:mb-0.5">
      <button
        aria-label="声音"
        aria-pressed={on}
        className={`paper-disc grid size-10 place-items-center [--paper-turn:-12deg] ${PAPER} ${PRESSED} ${FOCUS}`}
        onClick={() => {
          setSound(!on);
        }}
        type="button"
      >
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
        />
        <Icon aria-hidden="true" className={`size-5 ${ICON}`} />
      </button>
      {/* On a narrow screen there is no room under it that is not taken. */}
      <div className="max-sm:hidden">
        <Tip side="below">{on ? "声音已开启" : "声音已关闭"}</Tip>
      </div>
    </div>
  );
};
