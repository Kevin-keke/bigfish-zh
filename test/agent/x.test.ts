import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import type { CreatureAgent } from "../../src/server/creature-agent.ts";
import { loadX, saveX } from "../../src/server/db/store.ts";
import type { AdminPage, XConnect } from "../../src/world/admin.ts";
import { MINUTE } from "../../src/world/clock.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";
import {
  ORIGIN,
  newsIn,
  playing,
  postsIn,
  pretendX,
  signIn,
  wakeOnX,
} from "./on-x.ts";

/** The secret the tests' configuration sets. */
const SECRET = "a-secret-only-the-tests-know";

const asAdmin = (path: string, init: RequestInit = {}): Promise<Response> =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${SECRET}` },
    })
  );

/** Has the tokens Bigfish holds run out in a moment, as two hours would. */
const runDown = (sql: SqlStorage, refresh?: string): void => {
  const kept = loadX(sql);

  if (kept.tokens !== null) {
    saveX(sql, {
      ...kept,
      tokens: {
        ...kept.tokens,
        expiresAt: Date.now() + 1000,
        refresh: refresh ?? kept.tokens.refresh,
      },
    });
  }
};

/** Each time the app asked X to renew the sign-in. */
const renewals = (x: ReturnType<typeof pretendX>) =>
  x.sent.filter((sent) => sent.form.grant_type === "refresh_token");

describe("signing Bigfish in to X", () => {
  it("is begun by an admin and finished when X sends the browser back, at the Worker's own addresses", async () => {
    const x = pretendX();

    await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(playing().mind);
        agent.useX(x.ask);
      }
    );

    const begun = await asAdmin("/api/admin/x/connect", { method: "POST" });
    const answer = await begun.json<XConnect>();
    const address = answer.ok ? answer.url : "";
    const { code, state } = x.allow(address);

    // The browser is sent on to the admin page, which the site serves and
    // the world alone does not, so the answer is taken as it is.
    const back = await exports.default.fetch(
      `${ORIGIN}/api/x/callback?state=${state}&code=${code}`,
      { redirect: "manual" }
    );

    const shown = await asAdmin("/api/admin");
    const page = await shown.json<AdminPage>();

    expect(new URL(address).searchParams.get("redirect_uri")).toBe(
      `${ORIGIN}/api/x/callback`
    );
    expect([back.status, back.headers.get("Location")]).toStrictEqual([
      303,
      "/admin?x=connected",
    ]);
    expect(page.x).toMatchObject({
      account: { handle: "bigfish_world" },
      handle: "bigfish_world",
      trouble: null,
    });
    // What X handed over is shown to nobody, admin or not.
    expect(JSON.stringify(page)).not.toMatch(/access-1|refresh-1|a-secret/u);
  });

  it("is ended by an admin, and X is told that the tokens are done with", async () => {
    const x = pretendX();

    await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        await signIn(agent, x);
      }
    );

    const out = await asAdmin("/api/admin/x/disconnect", { method: "POST" });
    const page = await out.json<AdminPage>();

    expect(page.x).toMatchObject({ account: null, handle: "bigfish_world" });
    expect(x.sent.at(-1)).toMatchObject({
      address: "https://api.x.com/2/oauth2/revoke",
      form: { token: expect.stringMatching(/^refresh-/u) },
    });
  });

  it("is over all the same when X cannot be told", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX({ renewable: false });

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("signs-out-unheard"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        await signIn(agent, x);
        x.down = true;
        const page = await agent.disconnectX();

        return { kept: loadX(state.storage.sql), page };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();

    expect(result.page?.x?.account).toBeNull();
    expect(result.kept).toMatchObject({ account: null, tokens: null });
    // With no token for renewing, the one that was shown is handed back.
    expect(x.sent.at(-1)?.form).toStrictEqual({ token: "access-1" });
    expect(said).toStrictEqual([
      "X was not told that Bigfish has signed out: X could not be reached (TypeError).",
    ]);
  });

  it("takes a ticket once, and only the ticket it gave", async () => {
    const x = pretendX();

    const went = await runInDurableObject(
      env.CreatureAgent.getByName("one-ticket"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useX(x.ask);
        const stranger = await agent.finishX("a-ticket-nobody-gave", "a-code");
        const begun = await agent.connectX(ORIGIN);
        const { code, state } = x.allow(begun.ok ? begun.url : "");
        const forged = await agent.finishX(`${state}x`, code);
        const first = await agent.finishX(state, code);
        const again = await agent.finishX(state, code);

        return [stranger, forged, first, again];
      }
    );

    expect(went).toStrictEqual(["expired", "expired", "connected", "expired"]);
  });

  it("is not finished if it took too long, or the person at X said no", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("late-and-refused"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useX(x.ask);
        const slow = await agent.connectX(ORIGIN);
        const ticket = x.allow(slow.ok ? slow.url : "");
        const kept = loadX(sql);

        saveX(sql, {
          ...kept,
          signingIn:
            kept.signingIn === null
              ? null
              : { ...kept.signingIn, until: Date.now() - 1 },
        });

        const late = await agent.finishX(ticket.state, ticket.code);
        const begun = await agent.connectX(ORIGIN);
        const { state: refusedTicket } = x.allow(begun.ok ? begun.url : "");
        const refused = await agent.finishX(refusedTicket, "");
        const after = await agent.finishX(refusedTicket, "a-code");

        return { after, late, refused, x: agent.readAdmin()?.x };
      }
    );

    expect(result).toMatchObject({
      after: "expired",
      late: "expired",
      refused: "refused",
      x: { account: null },
    });
    // X was never asked for tokens.
    expect(x.sent).toStrictEqual([]);
  });

  it("is turned away if the browser was signed in to X as anyone but Bigfish", async () => {
    const x = pretendX({ account: { id: "77", username: "someone_else" } });

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("wrong-account"),
      async (agent: CreatureAgent, state) => ({
        outcome: await (async () => {
          await agent.onStart();

          return await signIn(agent, x);
        })(),
        kept: loadX(state.storage.sql),
      })
    );

    expect(result.outcome).toBe("wrong");
    expect(result.kept).toMatchObject({
      account: null,
      signingIn: null,
      tokens: null,
    });
  });

  it("takes Bigfish's name whatever its capitals", async () => {
    const x = pretendX({ account: { id: "2001", username: "Bigfish_World" } });

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("capitals"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        const outcome = await signIn(agent, x);

        return { account: agent.readAdmin()?.x?.account, outcome };
      }
    );

    expect(result).toMatchObject({
      account: { handle: "Bigfish_World" },
      outcome: "connected",
    });
  });

  it("fails, keeping nothing, when X will not exchange the code or cannot be asked", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("no-exchange"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        // With no pretend X to ask, the world asks the network and is refused.
        const begun = await agent.connectX(ORIGIN);
        const { state: ticket } = x.allow(begun.ok ? begun.url : "");
        const unreached = await agent.finishX(ticket, "a-code");
        agent.useX(x.ask);
        const again = await agent.connectX(ORIGIN);
        const second = x.allow(again.ok ? again.url : "");
        x.answerNext(500, { title: "Internal Server Error" });
        const refused = await agent.finishX(second.state, second.code);

        return { kept: loadX(state.storage.sql), refused, unreached };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();

    expect(result).toMatchObject({
      kept: { account: null, tokens: null },
      refused: "failed",
      unreached: "failed",
    });
    expect(said).toStrictEqual([
      "Signing in to X failed: X answered 403.",
      "Signing in to X failed: X answered 500: Internal Server Error",
    ]);
  });
});

describe("staying signed in to X", () => {
  it("renews the sign-in before it runs out, once, however many things want it at once", async () => {
    const x = pretendX();

    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("renews-once"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        runDown(state.storage.sql);
        // A post to send and a look at what was written, at the same moment.
        const started = [agent.startPost(), agent.checkMentions(Date.now())];
        await agent.whenX();

        return { kept: loadX(state.storage.sql), started };
      }
    );

    expect(result.started).toStrictEqual([true, true]);
    expect(renewals(x)).toHaveLength(1);
    expect(result.kept.tokens).toMatchObject({
      access: "access-2",
      refresh: "refresh-2",
    });
    expect(x.sent.slice(-2).map((sent) => sent.shown)).toStrictEqual([
      "Bearer access-2",
      "Bearer access-2",
    ]);
    expect(x.posted).toHaveLength(1);
  });

  it("is signed out when X will not renew it, and says why on the admin page", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("not-renewed"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        runDown(state.storage.sql, "a-token-x-has-forgotten");
        const asked = agent.checkMentions(Date.now());
        await agent.whenX();
        await agent.beatAt(morning);

        return { asked, page: agent.readAdmin() };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();
    const why = "X answered 400: Value passed for the token was invalid.";

    expect(result.asked).toBeTruthy();
    expect(result.page?.x).toMatchObject({
      account: null,
      trouble: { why: `Signed out: ${why}` },
    });
    expect(said).toStrictEqual([
      `The sign-in to X could not be renewed: ${why}`,
    ]);
    // Signed out, Bigfish's phone reaches nothing.
    expect(played.results).toStrictEqual([
      { ok: false, reason: "Your phone cannot reach X just now." },
    ]);
    expect(played.seen[0]?.x).toBeNull();
  });

  it("is signed out when it runs out and X gave no way to renew it", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX({ renewable: false });

    const page = await runInDurableObject(
      env.CreatureAgent.getByName("no-way-to-renew"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        runDown(state.storage.sql);
        agent.checkMentions(Date.now());
        await agent.whenX();

        return agent.readAdmin();
      }
    );

    warned.mockRestore();

    expect(page?.x).toMatchObject({
      account: null,
      trouble: { why: "Signed out: X gave no way to renew the sign-in." },
    });
    expect(renewals(x)).toHaveLength(0);
  });

  it("stays signed in when X cannot be reached to renew it, and tries again", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("renewal-unreached"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        runDown(state.storage.sql);
        x.down = true;
        const real = Date.now();
        agent.checkMentions(real);
        await agent.whenX();
        const during = agent.readAdmin()?.x;
        x.down = false;
        agent.checkMentions(real + 16 * 60_000);
        await agent.whenX();

        return { after: loadX(state.storage.sql), during };
      }
    );

    warned.mockRestore();

    expect(result.during).toMatchObject({
      account: { handle: "bigfish_world" },
      trouble: { why: "X could not be reached (TypeError)." },
    });
    expect(renewals(x)).toHaveLength(2);
    expect(result.after.tokens?.access).toBe("access-2");
  });
});

describe("a post of Bigfish's own", () => {
  it("is written on the phone, sent once and told as news with where to read it", async () => {
    const x = pretendX();

    const played = playing([
      { text: "Low tide, and @sam's crab is back.", type: "post" },
    ]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("posts"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        const doing = agent.state?.creature.activity.kind;
        const queued = postsIn(sql);
        const started = [agent.startPost(), agent.startPost()];
        await agent.whenX();

        const told = [
          agent.tellPosts(morning + 1),
          agent.tellPosts(morning + 2),
        ];

        await agent.beatAt(morning + 5 * MINUTE);

        return {
          doing,
          news: newsIn(sql),
          queued,
          sent: postsIn(sql),
          started,
          told,
        };
      }
    );

    const text = "Low tide, and sam's crab is back.";

    expect(result).toMatchObject({
      doing: "posting",
      queued: [{ post: null, status: "pending", text }],
      sent: [{ error: null, post: "9001", status: "sent", text }],
      // One at a time, and each is told once.
      started: [true, false],
      told: [true, false],
    });
    // It calls nobody: the sign is gone from the name before it is sent.
    expect(x.posted).toStrictEqual([{ answers: null, id: "9001", text }]);
    expect(result.news).toStrictEqual([
      {
        kind: "posted",
        link: "https://x.com/i/status/9001",
        text: `Bigfish posted on X: “${text}”`,
      },
    ]);
    expect(played.seen[1]?.news.map((event) => event.kind)).toContain("posted");
    expect(played.seen[0]?.x).toStrictEqual({
      postReadyInSeconds: 0,
      postsLeft: 3,
      repliesLeft: 100,
      waiting: [],
    });
  });

  it("is held to three a day, with an hour between them", async () => {
    const x = pretendX();
    const post = { text: "The tide is out.", type: "post" } as const;
    const played = playing([post, post, post, post, post]);

    const queued = await runInDurableObject(
      env.CreatureAgent.getByName("three-a-day"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);

        for (const minutes of [0, 5, 65, 130, 195, 200]) {
          // oxlint-disable-next-line no-await-in-loop -- one turn after another.
          await agent.beatAt(morning + minutes * MINUTE);
        }

        return postsIn(state.storage.sql);
      }
    );

    expect(played.results).toStrictEqual([
      { ok: true, summary: "在洼地用手机写东西." },
      {
        ok: false,
        reason: "You wrote a post not long ago. Give it another 55 分钟.",
      },
      { ok: true, summary: "在洼地用手机写东西." },
      { ok: true, summary: "在洼地用手机写东西." },
      { ok: false, reason: "You have written all your posts for today." },
      { ok: true, summary: expect.any(String) },
    ]);
    expect(queued).toHaveLength(3);
    expect(played.seen.map((seen) => seen.x?.postsLeft)).toStrictEqual([
      3, 2, 2, 1, 0, 0,
    ]);
    expect(played.seen[1]?.x?.postReadyInSeconds).toBe(55 * 60);
  });

  it("is told as not sent when X turns it down, with the trouble on the admin page", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("post-refused"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        x.answerNext(403, { detail: "You are not permitted to do that." });
        agent.startPost();
        await agent.whenX();
        agent.tellPosts(morning + 1);

        return {
          news: newsIn(sql),
          page: agent.readAdmin(),
          sent: postsIn(sql),
        };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();
    const why = "X answered 403: You are not permitted to do that.";

    expect(result.sent).toMatchObject([
      { error: why, post: null, status: "failed" },
    ]);
    expect(result.news).toStrictEqual([
      {
        kind: "posted",
        link: null,
        text: "The phone could not send what Bigfish wrote for X.",
      },
    ]);
    expect(result.page?.x).toMatchObject({
      account: { handle: "bigfish_world" },
      trouble: { at: expect.any(Number), why },
    });
    expect(said).toStrictEqual([`A post could not be sent to X: ${why}`]);
  });

  it("does not go out while Bigfish is paused", async () => {
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const sent = await runInDurableObject(
      env.CreatureAgent.getByName("post-paused"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        agent.pause();
        agent.startPost();
        await agent.whenX();

        return postsIn(state.storage.sql);
      }
    );

    expect(sent).toMatchObject([
      {
        error: "Bigfish is not signed in to X, or is being kept in bed.",
        status: "failed",
      },
    ]);
    expect(x.posted).toStrictEqual([]);
  });

  it("does not go out if Bigfish is signed out before it is sent", async () => {
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const sent = await runInDurableObject(
      env.CreatureAgent.getByName("post-signed-out"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        await agent.disconnectX();
        agent.startPost();
        await agent.whenX();

        return postsIn(state.storage.sql);
      }
    );

    expect(sent).toMatchObject([
      {
        error: "Bigfish is not signed in to X, or is being kept in bed.",
        status: "failed",
      },
    ]);
    expect(x.posted).toStrictEqual([]);
  });

  it("is never sent again after a restart that cut it short", async () => {
    const x = pretendX();
    const played = playing([{ text: "The tide is out.", type: "post" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("post-cut-short"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played);
        await agent.beatAt(morning);
        // As if the server had stopped with the post on its way to X.
        sql.exec("UPDATE x_posts SET status = 'sending'");
        await agent.onStart();
        const started = agent.startPost();
        await agent.whenX();
        agent.tellPosts(morning + 1);

        return { news: newsIn(sql), sent: postsIn(sql), started };
      }
    );

    expect(result.started).toBeFalsy();
    expect(result.sent).toMatchObject([
      {
        error: "Interrupted by a restart. It may have gone out.",
        status: "failed",
      },
    ]);
    expect(result.news).toMatchObject([
      { text: "The phone could not send what Bigfish wrote for X." },
    ]);
    expect(x.posted).toStrictEqual([]);
  });
});
