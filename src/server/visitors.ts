/**
 * Who a visitor is, as far as Bigfish's world ever knows: a random ID in a
 * signed cookie. There are no accounts. The signature stops one visitor
 * from passing as another.
 *
 * It does not stop a visitor from throwing the cookie away, and one who does
 * is a new visitor, with a new day's gift to leave. So what is left is
 * counted by where it was sent from as well, and for that a gift is kept
 * with a mark (`markOf`): never the address, and only until the day it was
 * left on is over.
 */

export const VISITOR_COOKIE = "pikku_visitor";

/** A year, in seconds. */
const COOKIE_MAX_AGE = 31_536_000;
const ID_BYTES = 16;

/** A signature is cut to this many bytes, which is plenty for a cookie. */
const SIGNATURE_BYTES = 16;

const encoder = new TextEncoder();

/** Bytes as text that is safe in a cookie and in a web address. */
const toText = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCodePoint(byte)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

export const newVisitorId = (): string =>
  toText(crypto.getRandomValues(new Uint8Array(ID_BYTES)));

const sign = async (secret: string, id: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(id));

  return toText(new Uint8Array(signature).subarray(0, SIGNATURE_BYTES));
};

/**
 * A mark that stands for where a request came from on one day: the network
 * and the day, signed with the world's own secret. The same network gives
 * the same mark all day, which is all that counting needs. It gives another
 * the next day, so nothing left on one day can be tied to anything left on
 * another, and without the secret no mark can be turned back into a network
 * or checked against one.
 */
export const markOf = async (
  secret: string,
  network: string,
  day: number
): Promise<string> => await sign(secret, `from:${day}:${network}`);

/** Whether two strings are the same, taking as long whichever way it goes. */
const same = (first: string, second: string): boolean => {
  let difference = Math.abs(first.length - second.length);

  for (let at = 0; at < first.length; at += 1) {
    difference += Math.abs(
      (first.codePointAt(at) ?? 0) - (second.codePointAt(at) ?? 0)
    );
  }

  return difference === 0;
};

/** The value to keep in a visitor's cookie: the ID and its signature. */
export const sealVisitor = async (
  secret: string,
  id: string
): Promise<string> => `${id}.${await sign(secret, id)}`;

const ID_PATTERN = /^[\w-]{16,64}$/u;

/** The visitor a sealed value belongs to, or null if it was not sealed by us. */
export const openVisitor = async (
  secret: string,
  sealed: string
): Promise<string | null> => {
  const [id, signature, ...rest] = sealed.split(".");

  if (
    id === undefined ||
    signature === undefined ||
    rest.length > 0 ||
    !ID_PATTERN.test(id)
  ) {
    return null;
  }

  return same(signature, await sign(secret, id)) ? id : null;
};

/** The visitor's sealed value out of a request's `Cookie` header, if there. */
export const cookieOf = (header: string | null): string | null => {
  for (const part of (header ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");

    if (name === VISITOR_COOKIE) {
      return value.join("=");
    }
  }

  return null;
};

/** The `Set-Cookie` header that gives a visitor their sealed value. */
export const visitorCookie = (sealed: string, secure: boolean): string =>
  [
    `${VISITOR_COOKIE}=${sealed}`,
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");

/**
 * The visitor a request comes from. One who has no cookie, or one that was
 * not sealed by us, is given a new ID, and `sealed` is the value to send back.
 */
export const visitorOf = async (
  secret: string,
  cookieHeader: string | null
): Promise<{ id: string; sealed: string | null }> => {
  const held = cookieOf(cookieHeader);
  const known = held === null ? null : await openVisitor(secret, held);

  if (known !== null) {
    return { id: known, sealed: null };
  }

  const id = newVisitorId();

  return { id, sealed: await sealVisitor(secret, id) };
};
