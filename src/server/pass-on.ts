/**
 * Hands a request on to the world when the world is running somewhere else.
 *
 * That is so while the site is being worked on. The site's server then runs
 * this project's Worker too, to answer the docs' assistant and search, and
 * it is sent every request first, the world's among them. But the world
 * itself runs beside it, under Wrangler, and there is to be one world. If
 * the site's server answered for it, a second world would begin there, with
 * a mind of its own to pay for. So what is the world's goes on to the world.
 */

/** What is answered when the world cannot be reached. */
const unreachable = (why: string): Response =>
  new Response(why, { status: 502 });

/**
 * Sends a request on to the world at `world`, an address such as
 * `http://localhost:8787`, and answers with what the world answered. The
 * live connection goes the same way: a request to open a WebSocket is passed
 * on as one, and the answer carries the socket back.
 */
export const passOn = async (
  request: Request,
  world: string | undefined,
  send: typeof fetch = fetch
): Promise<Response> => {
  if (world === undefined) {
    return unreachable(
      "The world runs beside the site in development, and nothing says where. Start both with `bun run dev`."
    );
  }

  const { origin, pathname, search } = new URL(request.url);
  const onward = new Request(new URL(`${pathname}${search}`, world), request);

  // The world only takes what is left for Bigfish from its own pages. Here
  // those are the site's pages, so the site's address stands for its own.
  // A request from anywhere else goes on saying where it came from.
  if (onward.headers.get("Origin") === origin) {
    onward.headers.set("Origin", new URL(world).origin);
  }

  try {
    // A redirect is the browser's to follow, not ours.
    return await send(onward, { redirect: "manual" });
  } catch {
    return unreachable(
      `The world is not answering at ${world}. Is it still starting, or has it stopped?`
    );
  }
};
