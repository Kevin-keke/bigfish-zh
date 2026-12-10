import { useEffect } from "react";
import type { ReactNode } from "react";

/** The name of the site, as the browser's tab gives it. */
export const SITE = "Bigfish’s World";

/** Names the browser's tab: the page, if there is one, before the site. */
export const useTitle = (title: string | null): void => {
  useEffect(() => {
    document.title = title === null ? SITE : `${title} · ${SITE}`;
  }, [title]);
};

interface ShellProps {
  /** What the browser's tab says, before the name of the site. */
  title: string;
  children: ReactNode;
}

/**
 * What is round a page that is not the island: the few that are for looking
 * after it, and the one for an address that leads nowhere.
 */
export const Shell = ({ title, children }: ShellProps) => {
  useTitle(title);

  return (
    <div className="isolate min-h-dvh bg-white text-stone-950">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:p-8">
        <nav aria-label="Pages" className="flex text-base/7 sm:text-sm/6">
          <a className="text-stone-500 hover:text-stone-950" href="/">
            &larr; Back to the island
          </a>
        </nav>
        <main className="flex flex-col gap-4">{children}</main>
      </div>
    </div>
  );
};

interface NoteProps {
  children: ReactNode;
}

/** A line that stands in for a page's contents while there are none. */
export const Note = ({ children }: NoteProps) => (
  <output className="text-ink/70 block py-16 text-center text-base/7 text-pretty sm:text-sm/6">
    {children}
  </output>
);

interface PageHeadingProps {
  title: string;
  children: ReactNode;
}

/** The name of a page and a sentence or two on what it shows. */
export const PageHeading = ({ title, children }: PageHeadingProps) => (
  <div className="flex flex-col gap-2 pt-2">
    <h1 className="text-2xl font-semibold tracking-tight text-balance text-stone-950">
      {title}
    </h1>
    <p className="max-w-[65ch] text-base/7 text-pretty text-stone-600 sm:text-sm/6">
      {children}
    </p>
  </div>
);
