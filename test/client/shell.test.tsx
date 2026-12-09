import { afterEach, describe, expect, it } from "bun:test";

import {
  Note,
  PageHeading,
  SITE,
  Shell,
  useTitle,
} from "../../src/client/shell.tsx";
import { draw, withPage } from "./page.ts";
import { find, wordsOf } from "./pages/find.ts";

interface NamedProps {
  title: string | null;
}

/** A page with nothing on it, which names the browser's tab. */
const Named = ({ title }: NamedProps): null => {
  useTitle(title);

  return null;
};

withPage();

afterEach(() => {
  document.title = "";
});

describe("the name on the browser's tab", () => {
  it("is the page's name before the site's", async () => {
    await draw(<Named title="Diary" />);

    expect(document.title).toBe(`Diary · ${SITE}`);
  });

  it("is the site's alone for a page with no name of its own", async () => {
    await draw(<Named title={null} />);

    expect(document.title).toBe(SITE);
  });

  it("changes when the page's name does", async () => {
    const on = await draw(<Named title="Diary" />);
    await draw(<Named title="Gifts" />, on);

    expect(document.title).toBe(`Gifts · ${SITE}`);
  });
});

describe("what is round a page that is not the island", () => {
  it("names the tab after the page", async () => {
    await draw(<Shell title="管理">Nothing yet.</Shell>);

    expect(document.title).toBe(`管理 · ${SITE}`);
  });

  it("has the way back to the island above the page", async () => {
    await draw(<Shell title="管理">Nothing yet.</Shell>);
    const back = find('nav[aria-label="Pages"] a');

    expect(wordsOf(back)).toBe("← Back to the island");
    expect(back.getAttribute("href")).toBe("/");
  });

  it("holds the page's contents as the main part of it", async () => {
    await draw(
      <Shell title="管理">
        <p>Something for a test.</p>
      </Shell>
    );

    expect(wordsOf(find("main"))).toBe("Something for a test.");
    expect(find("main p").parentElement).toBe<Element | null>(find("main"));
  });
});

describe("a line in place of a page's contents", () => {
  it("says what it is given, where a change to it is read out", async () => {
    await draw(<Note>Nothing here for a test.</Note>);

    expect(wordsOf(find("output"))).toBe("Nothing here for a test.");
  });
});

describe("a page's heading", () => {
  it("is the page's name, and under it a sentence on what the page shows", async () => {
    await draw(
      <PageHeading title="Studio">A sentence for a test.</PageHeading>
    );
    const name = find("h1");

    expect(wordsOf(name)).toBe("Studio");
    expect(wordsOf(find("h1 + p"))).toBe("A sentence for a test.");
  });
});
