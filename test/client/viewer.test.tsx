import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";

import { SITE } from "../../src/client/shell.tsx";
import type { Viewer as ViewerPage } from "../../src/client/viewer.tsx";
import { listening } from "./agent-stand-in.ts";
import { asked, draw, serve, settle, withPage } from "./page.ts";
import { find, seek, wordsOf } from "./pages/find.ts";
import { MORNING, found, worldAt } from "./pages/world.ts";
import { handed } from "./scene-stand-in.tsx";

/**
 * Whether the island is being built, as the viewer is told it. The viewer
 * loads the app, and whether there is a studio at all is settled when the app
 * is first loaded, so the tests say that it is before they load either.
 */
const BUILDING = "DEV";

const built = process.env[BUILDING];

/** The viewer, which is loaded once the stand-ins are there. */
let Viewer: typeof ViewerPage;

/** No page of the almanac can be had: each says so in place of itself. */
const outOfReach = (): Response => new Response(null, { status: 503 });

/** Puts the viewer on the screen at an address, as a page of the site does. */
const openAt = async (address: string): Promise<void> => {
  history.replaceState(null, "", address);
  await draw(<Viewer />);
  // A page that is fetched apart from the rest is there a moment later.
  await settle();
};

withPage();

beforeAll(async () => {
  process.env[BUILDING] = "true";
  ({ Viewer } = await import("../../src/client/viewer.tsx"));
});

beforeEach(() => {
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

describe("the viewer, as a page of the site puts it on the screen", () => {
  it("is the island at the island's address, listening to the one world", async () => {
    const world = worldAt(MORNING);
    await openAt("/");
    const looking = seek("output", "Looking for Bigfish…");
    await found(world);

    expect(wordsOf(find("h1"))).toBe(SITE);
    expect(looking).not.toBeNull();
    expect(listening()).toHaveLength(1);
    expect(handed.at(-1)?.state).toBe(world);
  });

  it("is the island with a page of the almanac open at that page's address", async () => {
    await openAt("/diary");

    expect(wordsOf(find("dialog h2"))).toBe("日记");
    expect(document.title).toBe(`日记 · ${SITE}`);
    expect(
      asked.some((request) => new URL(request.url).pathname === "/api/diary")
    ).toBeTruthy();
  });

  it("says there is nothing there at an address that is no page's", async () => {
    await openAt("/nowhere");

    expect(wordsOf(find("main output"))).toBe(
      "这里什么都没有。Bigfish 正在岛上。"
    );
    expect(document.title).toBe(`未找到 · ${SITE}`);
    expect(listening()).toHaveLength(0);
  });
});
