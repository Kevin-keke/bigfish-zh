/**
 * The pages there are, in the order the menu lists them.
 *
 * The site is built from the files under `pages/`, one for each address, so
 * an address added here needs a page added there.
 */
export const PAGES = [
  { href: "/", id: "island", label: "小岛" },
  { href: "/diary", id: "diary", label: "日记" },
  { href: "/memories", id: "memories", label: "记忆" },
  { href: "/gallery", id: "gallery", label: "画廊" },
  { href: "/gifts", id: "gifts", label: "礼物" },
  { href: "/brain", id: "brain", label: "心智" },
] as const;

/**
 * How Bigfish works is written up in pages of their own, apart from the island.
 * They are not part of the viewer: the menu's last button but one opens them
 * in a tab of their own.
 */
export const DOCS = { href: "/docs", label: "文档" } as const;

/**
 * Where to help pay for Bigfish's keep. It is somewhere else altogether, and
 * the button after the docs opens it in a tab of its own.
 */
export const SUPPORT = {
  href: "https://github.com/sponsors/haydenbleasel",
  label: "支持 Bigfish",
} as const;

/**
 * Where Bigfish's code is kept, for anyone who would read it or run a Bigfish
 * of their own. It is somewhere else altogether too, and the last button of
 * the menu opens it in a tab of its own.
 */
export const CODE = {
  href: "https://github.com/haydenbleasel/pikku",
  label: "Bigfish 的 GitHub",
} as const;

/** Pages that have an address and no place in the menu. */
const UNLISTED = [{ href: "/admin", id: "admin" }] as const;

/**
 * Pages for building the island with. They are there while it is being
 * worked on and are no part of the site that is built for visitors.
 */
const WORKSHOP = [{ href: "/studio", id: "studio" }] as const;

export type PageId =
  | (typeof PAGES)[number]["id"]
  | (typeof UNLISTED)[number]["id"]
  | (typeof WORKSHOP)[number]["id"];

/**
 * The page an address is for, or null if it is for none of them. `building`
 * says whether this is the island being worked on, not the built site.
 */
export const pageFor = (pathname: string, building = false): PageId | null => {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/u, "") : pathname;
  const pages = [...PAGES, ...UNLISTED, ...(building ? WORKSHOP : [])];

  return pages.find((page) => page.href === path)?.id ?? null;
};

/**
 * Every page but the island opens over the island as a panel, so the island
 * is never left. Each still has its own address, which opens it.
 */
export type PanelId = Exclude<(typeof PAGES)[number]["id"], "island">;

export type Panel = Extract<(typeof PAGES)[number], { id: PanelId }>;

export const PANELS: readonly Panel[] = PAGES.filter(
  (page): page is Panel => page.id !== "island"
);

/** The panel an address opens, or null if it opens none. */
export const panelFor = (pathname: string): PanelId | null => {
  const page = pageFor(pathname);

  return PANELS.find((panel) => panel.id === page)?.id ?? null;
};

/** The address that shows a panel, or the bare island for none. */
export const hrefFor = (panel: PanelId | null): string =>
  PAGES.find((page) => page.id === (panel ?? "island"))?.href ?? "/";
