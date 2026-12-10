import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { CreatureAgent } from "../../../src/server/creature-agent.ts";
import { loadX } from "../../../src/server/db/store.ts";
import { nextDayAt } from "../../../src/world/clock.ts";
import { ORIGIN, playing, postsIn, pretendX } from "../on-x.ts";

/**
 * This lot's world has a name set for X and no app there, which is how
 * most people's Bigfish runs. Nothing of X is to be had from it: no sign-in
 * can be begun or finished, nothing is asked of X, and a post that a mind
 * asks for all the same is turned away.
 */
describe("a Bigfish with no app at X", () => {
  it("cannot be signed in, whoever asks", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("no-app-no-sign-in"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useX(x.ask);
        const begun = await agent.connectX(ORIGIN);
        const finished = await agent.finishX("a-ticket", "a-code");
        const page = await agent.disconnectX();

        return { begun, finished, kept: loadX(state.storage.sql), page };
      }
    );

    expect(result.begun).toStrictEqual({ ok: false, why: "off" });
    expect(result.finished).toBe("expired");
    expect(result.page?.x).toMatchObject({ account: null, handle: null });
    expect(result.kept).toMatchObject({ signingIn: null, tokens: null });
    expect(x.sent).toStrictEqual([]);
  });

  it("asks X for nothing, and turns away a post that is asked for", async () => {
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("no-app-no-post"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(played.mind);
        agent.useX(x.ask);
        const real = Date.now();
        const asked = [agent.checkMentions(real), agent.startWeighing(real)];
        await agent.beatAt(nextDayAt(real));
        const sending = agent.startPost();
        await agent.whenX();

        return { asked, queued: postsIn(state.storage.sql), sending };
      }
    );

    expect(result).toStrictEqual({
      asked: [false, false],
      queued: [],
      sending: false,
    });
    expect(played.results).toStrictEqual([
      { ok: false, reason: "Your phone cannot reach X just now." },
    ]);
    expect(played.seen[0]?.x).toBeNull();
    expect(x.sent).toStrictEqual([]);
  });
});
