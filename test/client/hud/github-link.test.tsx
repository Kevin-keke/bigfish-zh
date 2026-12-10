import { describe, expect, it } from "bun:test";

import { GitHubLink } from "../../../src/client/hud/github-link.tsx";
import { CODE } from "../../../src/client/routes.ts";
import { draw, withPage } from "../page.ts";
import { found, named, wordsOf } from "./on-the-page.ts";

withPage();

describe("the way to Bigfish's code", () => {
  it("leads to where the code is kept, in a tab of its own", async () => {
    const within = await draw(<GitHubLink />);
    const link = named(within, "Bigfish 的 GitHub，在新标签页打开");

    expect(link.getAttribute("href")).toBe(CODE.href);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("has a mark printed on it solid, which a screen reader is not told of", async () => {
    const within = await draw(<GitHubLink />);
    const link = named(within, "Bigfish 的 GitHub，在新标签页打开");
    const mark = found(link.querySelector("svg"));

    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(mark.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(mark.querySelectorAll("path")).toHaveLength(1);
    expect(link.textContent).toBe("");
  });

  it("names itself for whoever points at it, over it and in from the edge of the page", async () => {
    const within = await draw(<GitHubLink />);
    const tip = found(within.querySelector("p"));

    expect(wordsOf(within, "p")).toStrictEqual(["Bigfish 的 GitHub"]);
    expect(tip.dataset.side).toBe("above");
    expect(tip.dataset.edge).toBe("page-end");
  });
});
