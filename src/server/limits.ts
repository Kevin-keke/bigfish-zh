/**
 * How often one address may ask the world for anything. The world is one
 * Durable Object, which answers one thing at a time and gives Bigfish's mind
 * its turns in between. Asking without end from one place would crowd out
 * everybody else, and Bigfish, so the Worker counts before it asks the object
 * anything, and turns away what is over the count.
 *
 * There are two counts: one of the requests that only read, and a far
 * smaller one of the few that could change something or that try the admin
 * secret. Cloudflare keeps them, where a request arrives, and
 * `wrangler.jsonc` says how many of each there may be in a minute. They are
 * kept quickly and not exactly: a little over may get through, and that is
 * enough.
 */

/** What keeps a count: a Workers rate limiting binding. */
export interface Counter {
  limit: (counted: { key: string }) => Promise<{ success: boolean }>;
}

/** The header Cloudflare puts the address a request came from in. */
const FROM = "CF-Connecting-IP";

/** How many groups an IPv6 address has, and how many of them name a network. */
const GROUPS = 8;
const NETWORK_GROUPS = 4;
const LEADING_ZEROS = /^0+(?=.)/u;

const groupsOf = (part: string): string[] =>
  part === "" ? [] : part.split(":");

/** A new address written out in full: every group, with no leading zeros. */
const written = (address: string): string[] => {
  // Two colons side by side stand for as many groups of nothing as are
  // needed to make the address up to its full length.
  const [front = "", back = ""] = address.toLowerCase().split("::");
  const before = groupsOf(front);
  const after = groupsOf(back);

  const left = Array.from(
    { length: Math.max(GROUPS - before.length - after.length, 0) },
    () => "0"
  );

  return [...before, ...left, ...after].map((group) =>
    group.replace(LEADING_ZEROS, "")
  );
};

/** A new address that ends in an old one, as `::ffff:203.0.113.7` does. */
const ENDS_IN_OLD = /^(?<front>.*:)(?<old>\d+\.\d+\.\d+\.\d+)$/u;

/** How many groups come before an old address written inside a new one. */
const BEFORE_OLD = 6;

/** What those groups are when the new address only stands for the old one. */
const STANDS_FOR_OLD = "0:0:0:0:0:ffff";

/**
 * The network an address is on. For an old address that is the address. For
 * a new one it is the first half: whoever has one such address has every
 * other with the same first half to send from, so they are counted as one.
 * A new address that only stands for an old one is that old address, and
 * not the nothing its first half would be, which every such address shares.
 */
export const networkOf = (address: string): string => {
  if (!address.includes(":")) {
    return address;
  }

  const { front, old } = ENDS_IN_OLD.exec(address)?.groups ?? {};

  if (front === undefined || old === undefined) {
    return written(address).slice(0, NETWORK_GROUPS).join(":");
  }

  // The old address at the end stands for the last two groups.
  const groups = written(`${front}0:0`);

  return groups.slice(0, BEFORE_OLD).join(":") === STANDS_FOR_OLD
    ? old
    : groups.slice(0, NETWORK_GROUPS).join(":");
};

/**
 * The network a request came from, or null where nothing says. Cloudflare
 * says, and on a developer's own machine Wrangler stands in for it and gives
 * every request that machine's address. Only a request handed straight to the
 * Worker, as a test's is, has none.
 */
export const networkFrom = (request: Request): string | null => {
  const from = request.headers.get(FROM);

  return from === null ? null : networkOf(from);
};

/**
 * Whether a request is one too many from where it came. Where nothing says
 * where that is, nothing is counted.
 */
export const isTooMany = async (
  request: Request,
  counter: Counter
): Promise<boolean> => {
  const from = networkFrom(request);

  if (from === null) {
    return false;
  }

  const { success } = await counter.limit({ key: from });

  return !success;
};

/** How long to wait before asking again, in seconds: one period of a count. */
const WAIT_SECONDS = "60";

/** What is said to a request that is one too many. */
export const tooMany = (): Response =>
  new Response("Too many requests", {
    headers: { "Cache-Control": "no-store", "Retry-After": WAIT_SECONDS },
    status: 429,
  });
