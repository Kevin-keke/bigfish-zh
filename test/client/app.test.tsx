import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";

import type { App as AppPage } from "../../src/client/app.tsx";
import { PANELS } from "../../src/client/routes.ts";
import type { PanelId } from "../../src/client/routes.ts";
import { SITE } from "../../src/client/shell.tsx";
import { asked, draw, serve, settle, withPage } from "./page.ts";
import { find, seek, wordsOf } from "./pages/find.ts";
import { MORNING, found, worldAt } from "./pages/world.ts";
import { handed } from "./scene-stand-in.tsx";

const NOWHERE = "这里什么都没有。Bigfish 正在岛上。";

/**
 * Whether the island is being built, as the viewer is told it. Whether there
 * is a studio at all is settled when the app is first loaded, so the tests
 * say that it is before they load it.
 */
const BUILDING = "DEV";

const built = process.env[BUILDING];

/** What each page of the almanac is called at its head. */
const NAMES: Readonly<Record<PanelId, string>> = {
  brain: "Bigfish 是谁",
  diary: "日记",
  gallery: "画廊",
  gifts: "礼物",
  memories: "记忆",
};

/** The address of each page of the almanac, and which page it is. */
const ADDRESSES = PANELS.map(({ href, id }) => [href, id] as const);

/** The app, which is loaded once the stand-ins are there. */
let App: typeof AppPage;

/** No page of the almanac can be had: each says so in place of itself. */
const outOfReach = (): Response => new Response(null, { status: 503 });

/** Opens the viewer at an address. */
const openAt = async (address: string): Promise<void> => {
  history.replaceState(null, "", address);
  await draw(<App />);
  // A page that is fetched apart from the rest is there a moment later.
  await settle();
};

withPage();

beforeAll(async () => {
  process.env[BUILDING] = "true";
  ({ App } = await import("../../src/client/app.tsx"));
  // The app fetches the studio apart from the rest. With it fetched once
  // already, a test has only a moment to wait for it.
  await import("../../src/client/pages/studio.tsx");
});

beforeEach(() => {
  process.env[BUILDING] = "true";
  serve(outOfReach);
});

afterEach(() => {
  handed.length = 0;
  localStorage.clear();
  history.replaceState(null, "", "/");
  document.title = "";
});

afterAll(() => {
  if (built === undefined) {
    Reflect.deleteProperty(process.env, BUILDING);
  } else {
    process.env[BUILDING] = built;
  }
});

describe("the viewer's page for an address", () => {
  it("is the island for the bare address, with nothing open over it", async () => {
    const world = worldAt(MORNING);
    await openAt("/");
    const looking = seek("output", "Looking for Bigfish…");
    await found(world);

    expect(looking).not.toBeNull();
    expect(handed.at(-1)?.state).toBe(world);
    expect(seek("dialog")).toBeNull();
    expect(document.title).toBe(SITE);
  });

  it.each(ADDRESSES)(
    "is the island with a page of the almanac open over it, for %s",
    async (href, id) => {
      await openAt(href);

      expect(seek("output", "Looking for Bigfish…")).not.toBeNull();
      expect(wordsOf(find("dialog h2"))).toBe(NAMES[id]);
      expect(document.title).toBe(`${NAMES[id]} · ${SITE}`);
      expect(
        asked.map((request) => new URL(request.url).pathname)
      ).toStrictEqual([`/api/${id}`]);
    }
  );

  it("is the same page for an address with a closing slash", async () => {
    await openAt("/gallery/");

    expect(wordsOf(find("dialog h2"))).toBe("画廊");
    expect(document.title).toBe(`画廊 · ${SITE}`);
  });

  it("is the admin page for its address, apart from the island", async () => {
    await openAt("/admin");

    expect(wordsOf(find("main h1"))).toBe("管理");
    expect(document.title).toBe(`管理 · ${SITE}`);
    expect(find('nav[aria-label="Pages"] a').getAttribute("href")).toBe("/");
    expect(handed).toHaveLength(0);
  });

  it("says there is nothing there for an address that is no page's", async () => {
    await openAt("/diary/yesterday");

    expect(wordsOf(find("main output"))).toBe(NOWHERE);
    expect(document.title).toBe(`未找到 · ${SITE}`);
    expect(find('nav[aria-label="Pages"] a').getAttribute("href")).toBe("/");
    expect(handed).toHaveLength(0);
  });
});

describe("the studio's address", () => {
  it("is the studio while the island is being built, set from the address", async () => {
    await openAt("/studio?doing=sleeping&place=hollow");

    expect(wordsOf(find("main h1"))).toBe("Studio");
    expect(document.title).toBe(`Studio · ${SITE}`);
    expect(handed.at(-1)?.state.creature.activity).toMatchObject({
      kind: "sleeping",
      placeId: "hollow",
    });
    expect(find('nav[aria-label="Pages"] a').getAttribute("href")).toBe("/");
  });

  it("is no page at all on the built site", async () => {
    Reflect.deleteProperty(process.env, BUILDING);
    await openAt("/studio");

    expect(wordsOf(find("main output"))).toBe(NOWHERE);
    expect(document.title).toBe(`未找到 · ${SITE}`);
    expect(handed).toHaveLength(0);
  });
});
