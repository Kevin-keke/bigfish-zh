import { describe, expect, it } from "bun:test";

import { HOUR } from "../../src/world/clock.ts";
import {
  POSTS_PER_DAY,
  POST_MAX_WEIGHT,
  POST_REST_MS,
  REPLIES_PER_DAY,
  sameHandle,
  tidyHandle,
  tidyPost,
  weighPost,
} from "../../src/world/posts.ts";

describe("how much a post weighs", () => {
  it("counts a letter of the commonest alphabets as one, and anything else as two", () => {
    expect(weighPost("Low tide")).toBe(8);
    expect(weighPost("Привет, море")).toBe(12);
    expect(weighPost("“So—”")).toBe(5);
    expect(weighPost("海")).toBe(2);
    expect(weighPost("🦫")).toBe(2);
  });

  it("counts a letter and its accent as the one letter they make", () => {
    expect(weighPost("é")).toBe(1);
    expect(weighPost("")).toBe(0);
  });
});

describe("the words of a post", () => {
  it("go out on one line", () => {
    expect(tidyPost("  The tide\r\nis  out.\u0007 ")).toStrictEqual({
      ok: true,
      text: "The tide is out.",
    });
  });

  it("call nobody: a name keeps its letters and loses its sign", () => {
    expect(tidyPost("Thank you @sam and ＠Mo_2!")).toStrictEqual({
      ok: true,
      text: "Thank you sam and Mo_2!",
    });
    // A sign that is not in front of a name calls nobody, and stays.
    expect(tidyPost("Meet me @ the jetty")).toStrictEqual({
      ok: true,
      text: "Meet me @ the jetty",
    });
  });

  it("are turned away whole if there are none", () => {
    expect(tidyPost(" \n\t ")).toStrictEqual({ ok: false, why: "empty" });
    expect(tidyPost("")).toStrictEqual({ ok: false, why: "empty" });
  });

  it("are turned away if they carry a web address, or anything X would draw as one", () => {
    const refused = { ok: false, why: "address" } as const;

    expect(tidyPost("See https://example.com/tides")).toStrictEqual(refused);
    expect(tidyPost("See WWW.example.com")).toStrictEqual(refused);
    expect(tidyPost("It is on example.com somewhere")).toStrictEqual(refused);
    expect(tidyPost("The tide is out.Then it comes in.")).toStrictEqual(
      refused
    );
  });

  it("may have full stops in them that make no address", () => {
    for (const words of [
      "It was 3.5 metres, e.g. quite high.",
      "Wait...what was that?",
      "Up at 6 a.m. again. Good.",
    ]) {
      expect(tidyPost(words)).toStrictEqual({ ok: true, text: words });
    }
  });

  it("may weigh as much as X allows and no more, and are never cut short", () => {
    const most = "x".repeat(POST_MAX_WEIGHT);

    expect(tidyPost(most)).toStrictEqual({ ok: true, text: most });
    expect(tidyPost(`${most}x`)).toStrictEqual({ ok: false, why: "long" });
    // A picture weighs two, so half as many of them fit.
    expect(tidyPost("🦫".repeat(POST_MAX_WEIGHT / 2)).ok).toBeTruthy();
    expect(tidyPost("🦫".repeat(POST_MAX_WEIGHT / 2 + 1))).toStrictEqual({
      ok: false,
      why: "long",
    });
  });
});

describe("a name on X", () => {
  it("is letters, digits and underscores, with or without its sign", () => {
    expect(tidyHandle("bigfish_world")).toBe("bigfish_world");
    expect(tidyHandle(" @Sam_2 ")).toBe("Sam_2");
    expect(tidyHandle("＠sam")).toBe("sam");
  });

  it("is nothing else", () => {
    expect(tidyHandle("")).toBeNull();
    expect(tidyHandle("@")).toBeNull();
    expect(tidyHandle("sam smith")).toBeNull();
    expect(tidyHandle("sam.smith")).toBeNull();
    expect(tidyHandle("a".repeat(16))).toBeNull();
  });

  it("is the same name whatever its capitals", () => {
    expect(sameHandle("Bigfish_World", "bigfish_world")).toBeTruthy();
    expect(sameHandle("bigfish_world", "pikku_wor1d")).toBeFalsy();
  });
});

describe("how much Bigfish may write in a day", () => {
  it("is a few posts with an hour between them, and a great many more answers", () => {
    expect(POSTS_PER_DAY).toBe(3);
    expect(REPLIES_PER_DAY).toBe(100);
    expect(POST_REST_MS).toBe(HOUR);
  });
});
