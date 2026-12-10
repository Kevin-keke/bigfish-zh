import type { XOutcome } from "../world/admin.ts";

/**
 * Where X sends a browser back to once someone has said yes or no to
 * signing Bigfish in. It is the one request to the world that changes
 * something without the admin secret, which a browser coming back from X
 * cannot carry. What it carries instead is a ticket that only an admin's own
 * request could have had made, a few minutes before, and that is good once.
 */

/** The part of Bigfish's world a sign-in comes back to. */
export interface XWorld {
  finishX: (state: string, code: string) => Promise<XOutcome>;
}

/** The longest ticket or code that is passed on. X's own are far shorter. */
const FIELD_MAX = 1024;

/**
 * Finishes a sign-in and sends the browser on to the admin page, which says
 * how it went. With no ticket there is no sign-in to finish, and the world
 * is not asked. With a ticket and no code, the person said no.
 */
export const finishSignIn = async (
  url: URL,
  world: XWorld
): Promise<Response> => {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";

  const outcome: XOutcome =
    state === "" || state.length > FIELD_MAX || code.length > FIELD_MAX
      ? "expired"
      : await world.finishX(state, code);

  return new Response(null, {
    headers: { "Cache-Control": "no-store", Location: `/admin?x=${outcome}` },
    status: 303,
  });
};
