interface SourceProps {
  /** The address of a page Bigfish read, or of a page of this site. */
  link: string;
}

const LINK =
  "text-ink underline decoration-ink/35 underline-offset-2 hover:decoration-ink";

/** The pages of this site that an event can point to, and what to call them. */
const OWN: ReadonlyMap<string, string> = new Map([
  ["/gallery", "在画廊里看看"],
]);

/** The only kinds of address a link out of this site may have. */
const OPEN_WEB: ReadonlySet<string> = new Set(["https:", "http:"]);

/**
 * An address taken apart, or null if it is not one. `URL.canParse` would
 * say as much, but a browser a few years old has not got it, and there one
 * link would take the whole diary down.
 */
const parsed = (link: string): URL | null => {
  try {
    return new URL(link);
  } catch {
    return null;
  }
};

/** The site a page on the open web is on, or null if it is not such a page. */
const siteOf = (link: string): string | null => {
  const address = parsed(link);

  return address !== null && OPEN_WEB.has(address.protocol)
    ? address.hostname.replace(/^www\./u, "")
    : null;
};

/**
 * The link beside something that happened. For something Bigfish made it goes
 * to the gallery. For a page Bigfish read on the web it goes there, for a
 * visitor to read it too: it opens apart from this site, and passes nothing
 * on about where it came from.
 *
 * The world only ever sends an address on the open web, and this checks it
 * again all the same: anything else is given no link at all, since a link
 * can be made to do more than open a page.
 */
export const Source = ({ link }: SourceProps) => {
  const own = OWN.get(link);

  if (own !== undefined) {
    return (
      <a className={LINK} href={link}>
        {own}
      </a>
    );
  }

  const site = siteOf(link);

  if (site === null) {
    return null;
  }

  return (
    <a
      className={LINK}
      href={link}
      rel="noopener noreferrer nofollow"
      target="_blank"
    >
      在 {site} 上阅读
    </a>
  );
};
