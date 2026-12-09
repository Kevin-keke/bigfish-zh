import { SquareArrowDownLeftEnter, SquareArrowUpRightExit } from "lucide-react";

import { FOCUS, ICON, PAPER, PRESSED } from "./surface.ts";
import { Tip } from "./tip.tsx";

interface InterfaceSwitchProps {
  /** Whether everything laid over the island has been put away. */
  bare: boolean;
  onSwitch: () => void;
}

/**
 * Puts away everything laid over the island, for anyone who would sooner
 * just watch, and brings it back. It is the one piece of paper that stays
 * when the rest has gone, so that there is a way back.
 */
export const InterfaceSwitch = ({ bare, onSwitch }: InterfaceSwitchProps) => {
  const Icon = bare ? SquareArrowDownLeftEnter : SquareArrowUpRightExit;

  return (
    <div className="group relative">
      <button
        aria-label="只看小岛"
        aria-pressed={bare}
        className={`paper-disc grid size-10 place-items-center [--paper-turn:14deg] ${PAPER} ${PRESSED} ${FOCUS}`}
        onClick={onSwitch}
        type="button"
      >
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
        />
        <Icon aria-hidden="true" className={`size-5 ${ICON}`} />
      </button>
      <Tip edge="page-start" side="above">
        {bare ? "显示全部" : "只看小岛"}
      </Tip>
    </div>
  );
};
