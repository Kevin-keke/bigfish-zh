import { afterEach, describe, expect, it } from "bun:test";

import { useWelcome, Welcome } from "../../../src/client/hud/welcome.tsx";
import { draw, press, withPage } from "../page.ts";
import { found, worded } from "./on-the-page.ts";

withPage();

/** The name the browser keeps under whether the note has been read. */
const KEPT = "pikku-met";

/** The island's page: the note while it is still to be read. */
const Island = () => {
  const [unread, read] = useWelcome();

  return unread ? <Welcome onClose={read} /> : <p>Only the island.</p>;
};

/** How many times the note has asked to be put away. */
const put = { away: 0 };

const onClose = (): void => {
  put.away += 1;
};

const refuse = (): never => {
  throw new Error("Nothing may be kept here.");
};

/** What the browser has to keep things in, before a test puts its own there. */
let own: PropertyDescriptor | undefined;

/** Gives the page a browser that will keep nothing, and says so loudly. */
const keepNothing = (): void => {
  own = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: refuse, removeItem: refuse, setItem: refuse },
  });
};

describe("the note for a first visit", () => {
  afterEach(() => {
    if (own) {
      Object.defineProperty(globalThis, "localStorage", own);
      own = undefined;
    }

    localStorage.removeItem(KEPT);
    put.away = 0;
  });

  it("says what the visitor is looking at, under its own heading", async () => {
    const within = await draw(<Welcome onClose={onClose} />);
    const note = found(within.querySelector("section"));

    const heading = document.querySelector(
      `#${note.getAttribute("aria-labelledby")}`
    );

    expect(heading?.textContent).toBe("这就是 Bigfish");
    expect(note.textContent).toContain("它的心智是一个 AI，没有人在操控");
    expect(note.textContent).toContain("顶角的按钮可以打开");
  });

  it("links to the docs, in a tab of their own", async () => {
    const within = await draw(<Welcome onClose={onClose} />);
    const link = worded(within, "a", "它是怎么运作的，在新标签页打开");

    expect(link.getAttribute("href")).toBe("/docs");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("asks to be put away when Watch Bigfish is pressed", async () => {
    const within = await draw(<Welcome onClose={onClose} />);
    await press(worded(within, "button", "去看 Bigfish"));

    expect(put.away).toBe(1);
  });

  it("is shown to someone who has not been before", async () => {
    const within = await draw(<Island />);

    expect(within.querySelector("h2")?.textContent).toBe("这就是 Bigfish");
  });

  it("is put away once read, and the browser remembers that it was", async () => {
    const within = await draw(<Island />);
    await press(worded(within, "button", "去看 Bigfish"));

    expect(within.textContent).toBe("Only the island.");
    expect(localStorage.getItem(KEPT)).toBe("yes");
  });

  it("is not shown again to someone who has read it", async () => {
    const first = await draw(<Island />);
    await press(worded(first, "button", "去看 Bigfish"));
    const next = await draw(<Island />);

    expect(next.textContent).toBe("Only the island.");
  });

  it("is put away for now, and there again next time, where the browser keeps nothing", async () => {
    keepNothing();
    const first = await draw(<Island />);
    await press(worded(first, "button", "去看 Bigfish"));
    const next = await draw(<Island />);

    expect(first.textContent).toBe("Only the island.");
    expect(next.querySelector("h2")?.textContent).toBe("这就是 Bigfish");
  });
});
