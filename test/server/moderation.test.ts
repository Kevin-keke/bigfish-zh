import { describe, expect, it } from "bun:test";

import type { ModerationClient } from "../../src/server/mind/moderation.ts";
import {
  createModerator,
  createPictureModerator,
  isFitToShow,
  trustWords,
} from "../../src/server/mind/moderation.ts";

/** A pretend moderation endpoint that gives the verdicts it is told to. */
const pretend = (flags: boolean[]) => {
  const asked: { input: unknown; model: string }[] = [];

  const client: ModerationClient = {
    moderations: {
      create: (body) => {
        asked.push(body);

        return Promise.resolve({
          results: flags.map((flagged) => ({ flagged })),
        });
      },
    },
  };

  return { asked, client };
};

describe("the check on Bigfish's words", () => {
  it("passes words the endpoint has no trouble with", async () => {
    const { asked, client } = pretend([false]);

    await expect(createModerator(client)("G'day!")).resolves.toBeTruthy();
    expect(asked).toStrictEqual([
      { input: "G'day!", model: "omni-moderation-latest" },
    ]);
  });

  it("checks a picture the same way, given as a data URL", async () => {
    const { asked, client } = pretend([false]);
    const flagged = pretend([true]);
    const picture = "data:image/jpeg;base64,AAAA";

    await expect(createPictureModerator(client)(picture)).resolves.toBeTruthy();
    await expect(
      createPictureModerator(flagged.client)(picture)
    ).resolves.toBeFalsy();
    expect(asked).toStrictEqual([
      {
        input: [{ image_url: { url: picture }, type: "image_url" }],
        model: "omni-moderation-latest",
      },
    ]);
  });

  it("stops words the endpoint flags", async () => {
    const { client } = pretend([true]);

    await expect(createModerator(client)("Something.")).resolves.toBeFalsy();
  });

  it("does not take an answer with no verdict as a pass", async () => {
    const { client } = pretend([]);

    await expect(createModerator(client)("Something.")).resolves.toBeFalsy();
  });

  it("fails words when the endpoint cannot be reached", async () => {
    const client: ModerationClient = {
      moderations: { create: () => Promise.reject(new Error("Offline.")) },
    };

    await expect(
      isFitToShow(createModerator(client), "G'day!")
    ).resolves.toBeFalsy();
  });

  it("lets a scripted mind's own lines through", async () => {
    await expect(isFitToShow(trustWords, "No rush.")).resolves.toBeTruthy();
  });
});
