import { describe, expect, it } from "bun:test";
import { globSync } from "node:fs";

import { PAGES } from "../../src/client/routes.ts";

/** The files the site is built from, which Blume makes a page of each. */
const BUILT = new Set(
  globSync("pages/**/*.astro").map((file) => file.replaceAll("\\", "/"))
);

const isBuilt = (file: string): boolean => BUILT.has(`pages/${file}`);

describe("the pages the site is built from", () => {
  it("has one for every address in the menu", () => {
    const missing = PAGES.map((page) =>
      page.href === "/" ? "index.astro" : `${page.href.slice(1)}.astro`
    ).filter((file) => !isBuilt(file));

    expect(missing).toStrictEqual([]);
  });

  it("has one each for the admin page and the studio, kept out of the sitemap", () => {
    expect(isBuilt("admin/[...view].astro")).toBeTruthy();
    expect(isBuilt("studio/[...view].astro")).toBeTruthy();
  });
});
