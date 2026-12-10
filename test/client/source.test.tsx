import { afterEach, describe, expect, it, spyOn } from "bun:test";

import { Source } from "../../src/client/source.tsx";
import { draw, withPage } from "./page.ts";
import { find, wordsOf } from "./pages/find.ts";

/** A page on the web, for Bigfish to have read. */
const READ = "https://www.example.com/capybaras?page=2";

withPage();

/** The watches a test keeps on the browser, each lifted after the test. */
const lifts: (() => void)[] = [];

describe("the link beside something that happened", () => {
  afterEach(() => {
    for (const lift of lifts.splice(0)) {
      lift();
    }
  });

  it("does not ask the browser whether an address parses, as an older one cannot say", async () => {
    // A browser a few years old has no `URL.canParse`. Here it is there,
    // and wrong, so a page that asked it would give no link.
    const canParse = spyOn(URL, "canParse").mockReturnValue(false);
    lifts.push(() => {
      canParse.mockRestore();
    });
    const read = await draw(<Source link={READ} />);
    const not = await draw(<Source link="somewhere or other" />);

    expect(read.querySelector("a")?.getAttribute("href")).toBe(READ);
    expect(not.querySelector("a")).toBeNull();
  });

  it("goes to the gallery for something Bigfish made, and stays on this site", async () => {
    await draw(<Source link="/gallery" />);
    const link = find("a");

    expect(wordsOf(link)).toBe("在画廊里看看");
    expect(link.getAttribute("href")).toBe("/gallery");
    expect(link.getAttribute("target")).toBeNull();
    expect(link.getAttribute("rel")).toBeNull();
  });

  it("goes to a page Bigfish read, and names the site it is on", async () => {
    await draw(<Source link={READ} />);
    const link = find("a");

    expect(wordsOf(link)).toBe("在 example.com 上阅读");
    expect(link.getAttribute("href")).toBe(READ);
  });

  it("opens a page Bigfish read apart from this site, and passes nothing on", async () => {
    await draw(<Source link={READ} />);
    const link = find("a");

    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer nofollow");
  });

  it("keeps the whole of a site's name but a leading www", async () => {
    await draw(<Source link="https://news.example.org/www.html" />);

    expect(wordsOf(find("a"))).toBe("在 news.example.org 上阅读");
  });

  it("gives no link to anything but a page on the open web", async () => {
    const links: (Element | null)[] = [];

    for (const link of [
      "somewhere or other",
      // An address that runs a script, put together here as the linter
      // will not have one written out.
      ["javascript", "void 0"].join(":"),
      "data:text/html,hello",
      "ftp://example.com/capybaras",
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- one page, drawn in turn
      const within = await draw(<Source link={link} />);
      links.push(within.querySelector("a"));
    }

    expect(links).toStrictEqual([null, null, null, null]);
  });
});
