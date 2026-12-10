import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { FOCUS, ICON } from "./surface.ts";

interface PanelProps {
  title: string;
  /** A stamp to print beside the title, by its address, if there is one. */
  stamp: string | null;
  onClose: () => void;
  children: ReactNode;
}

/** One stroke of a brush, for under a page's name. */
const BRUSH = "M2 5Q31 .5 75 3.3Q86 5.1 78 6.1Q39 4.5 6 8Q1 8 2 5Z";

/**
 * A panel that opens over the island, as a page of Bigfish's almanac: down
 * the right-hand side on a wide screen, and over most of a narrow one. The
 * island carries on behind it and can still be moved about.
 */
export const Panel = ({ title, stamp, onClose, children }: PanelProps) => {
  const panel = useRef<HTMLDialogElement>(null);

  // Whoever opened it by keyboard is taken into it, and put back after.
  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus({ preventScroll: true });

    return () => {
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const shut = (event: KeyboardEvent): void => {
      // Escape also cancels words half written in a script that is typed a
      // few keys to a character. That is not a wish to shut the page, which
      // would throw away the note they were being written in.
      if (event.key === "Escape" && !event.isComposing) {
        onClose();
      }
    };

    document.addEventListener("keydown", shut);

    return () => {
      document.removeEventListener("keydown", shut);
    };
  }, [onClose]);

  return (
    <dialog
      aria-labelledby="panel-title"
      className="text-ink fixed z-20 m-0 h-auto max-h-none w-auto max-w-none overflow-visible border-0 bg-transparent p-0 transition-[opacity,translate] duration-200 ease-out outline-none max-sm:inset-x-1 max-sm:top-[calc(var(--edge-top)+--spacing(13.5))] max-sm:bottom-[max(--spacing(1.5),env(safe-area-inset-bottom))] sm:top-[calc(var(--edge-top)+--spacing(14.5))] sm:right-(--edge-right) sm:bottom-[calc(var(--edge-bottom)+--spacing(14))] sm:left-auto sm:w-109 starting:translate-y-3 starting:opacity-0 motion-reduce:starting:translate-y-0"
      id="panel"
      open
      ref={panel}
      tabIndex={-1}
    >
      <div aria-hidden="true" className="book-cover" />
      <div aria-hidden="true" className="book-stack" />
      <div className="book-sheet">
        <header className="relative shrink-0 pt-5 pr-14 pb-2.5 pl-9">
          <h2
            className="font-script text-ink text-[2.5rem]/[1.25] sm:text-[2.9375rem]/[1.25]"
            id="panel-title"
          >
            {title}
          </h2>
          <svg
            aria-hidden="true"
            className="fill-coral -mt-0.5 block h-2.25 w-19.25 -rotate-2"
            viewBox="0 0 85 9"
          >
            <path d={BRUSH} />
          </svg>
          {stamp === null ? null : (
            <img
              alt=""
              className="absolute right-14 bottom-1 h-10.5 w-11.25 object-contain mix-blend-multiply"
              src={stamp}
            />
          )}
          <button
            aria-label="关闭"
            className={`hover:bg-paper-bright absolute top-4 right-4 grid size-8 place-items-center bg-[#f5e3ba] shadow-[0_2px_0_#cbb48d] active:translate-y-px ${FOCUS}`}
            onClick={onClose}
            type="button"
          >
            <span
              aria-hidden="true"
              className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
            />
            <X aria-hidden="true" className={`size-4.5 ${ICON}`} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:#b2a27c_transparent] flex-col gap-5 overflow-y-auto overscroll-contain pt-2 pr-7 pb-6 pl-9">
          {children}
        </div>
      </div>
      <i aria-hidden="true" className="book-ring top-46.25" />
      <i aria-hidden="true" className="book-ring bottom-25.75" />
    </dialog>
  );
};
