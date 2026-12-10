import { useCallback, useState } from "react";

import { keep, kept } from "../kept.ts";
import { DOCS } from "../routes.ts";
import { PAPER } from "./surface.ts";

/**
 * A note for someone who has not been before, on what they are looking at.
 * It is said once and then kept away. None of it is Bigfish's: what Bigfish
 * says comes from the mind and shows over Bigfish's head, and this is the
 * page's own, like the names on its buttons.
 */

const KEY = "pikku-met";
const MET = "yes";

/**
 * Whether the note is still to be read, and the way to say that it has
 * been. Where the browser keeps nothing, it is there again next time.
 */
export const useWelcome = (): readonly [boolean, () => void] => {
  const [met, setMet] = useState(() => kept(KEY) === MET);

  const meet = useCallback((): void => {
    keep(KEY, MET);
    setMet(true);
  }, []);

  return [!met, meet];
};

interface WelcomeProps {
  /** Puts the note away for good. */
  onClose: () => void;
}

/**
 * The note itself: a piece of paper laid over the foot of the island. On a
 * wide screen it is in the bottom corner, clear of Bigfish. Where there is
 * no room beside the rings it lies above them, across the foot of the page.
 * A narrow screen is not shown it at all: it would cover Bigfish there.
 */
export const Welcome = ({ onClose }: WelcomeProps) => (
  <section
    aria-labelledby="welcome-title"
    className={`paper-slip flex w-full max-w-md flex-col gap-2 px-6 pt-4 pb-5 text-base/6 text-pretty transition-[opacity,translate] duration-200 ease-out sm:text-[0.9375rem]/[1.375rem] xl:fixed xl:bottom-(--edge-bottom) xl:left-(--edge-left) xl:w-88 starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0 ${PAPER}`}
  >
    <h2 className="text-xl/7 font-bold text-balance" id="welcome-title">
      这就是 Bigfish
    </h2>
    <p>
      一条住在这座岛上、自己决定下一步做什么的大肥鱼。它的心智是一个
      AI，没有人在操控，你所看到的一切正发生在当下。
    </p>
    <p>
      顶角的按钮可以打开它的日记、记忆、它做出来的东西，以及访客留给它的礼物。
    </p>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1.5 font-semibold">
      <button
        className="bg-ink text-paper-bright hover:bg-ink/85 focus-visible:outline-ink rounded-full px-4 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 active:translate-y-px"
        onClick={onClose}
        type="button"
      >
        去看 Bigfish
      </button>
      <a
        className="decoration-ink/50 hover:decoration-ink focus-visible:outline-ink rounded-sm underline decoration-2 underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2"
        href={DOCS.href}
        rel="noopener noreferrer"
        target="_blank"
      >
        它是怎么运作的<span className="sr-only">，在新标签页打开</span>
      </a>
    </div>
  </section>
);
