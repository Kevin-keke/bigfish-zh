import { describe, expect, it } from "bun:test";

import type { Counter } from "../../src/server/limits.ts";
import {
  isTooMany,
  networkFrom,
  networkOf,
  tooMany,
} from "../../src/server/limits.ts";

/** A count that lets so many through for each key, and says what it was asked. */
const counting = (allowed: number) => {
  const asked: string[] = [];

  const counter: Counter = {
    limit: ({ key }) => {
      asked.push(key);

      return Promise.resolve({
        success: asked.filter((was) => was === key).length <= allowed,
      });
    },
  };

  return { asked, counter };
};

const from = (address: string | null): Request =>
  new Request("https://bigfish.example/api/diary", {
    headers: address === null ? {} : { "CF-Connecting-IP": address },
  });

describe("the network an address is on", () => {
  it("is the whole of an old address", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
  });

  it("is the first half of a new one, however it is written", () => {
    expect(networkOf("2001:db8:12:34:5:6:7:8")).toBe("2001:db8:12:34");
    expect(networkOf("2001:DB8:0012:0034::8")).toBe("2001:db8:12:34");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("::1")).toBe("0:0:0:0");
    expect(networkOf("2001:db8:12:34::")).toBe("2001:db8:12:34");
  });

  it("is the old address where a new one only stands for it", () => {
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::FFFF:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("0:0:0:0:0:ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("0000::ffff:198.51.100.2")).toBe("198.51.100.2");
    // Two such visitors are two, and not one network of nothing.
    expect(networkOf("::ffff:203.0.113.7")).not.toBe(
      networkOf("::ffff:203.0.113.8")
    );
  });

  it("is the first half of a new one that only ends in an old one", () => {
    expect(networkOf("64:ff9b::203.0.113.7")).toBe("64:ff9b:0:0");
    expect(networkOf("2001:db8:12:34:5:6:203.0.113.7")).toBe("2001:db8:12:34");
  });
});

describe("the network a request came from", () => {
  it("is the network of the address Cloudflare says it came from", () => {
    expect(networkFrom(from("203.0.113.7"))).toBe("203.0.113.7");
    expect(networkFrom(from("2001:DB8:0012:0034::8"))).toBe("2001:db8:12:34");
  });

  it("is not known where nothing says", () => {
    expect(networkFrom(from(null))).toBeNull();
  });
});

describe("counting how often one address asks", () => {
  it("lets through what is within the count, and turns away what is over it", async () => {
    const { counter } = counting(2);

    await expect(isTooMany(from("203.0.113.7"), counter)).resolves.toBeFalsy();
    await expect(isTooMany(from("203.0.113.7"), counter)).resolves.toBeFalsy();
    await expect(isTooMany(from("203.0.113.7"), counter)).resolves.toBeTruthy();
    await expect(isTooMany(from("203.0.113.8"), counter)).resolves.toBeFalsy();
  });

  it("counts every address on one network as one", async () => {
    const { asked, counter } = counting(1);

    await isTooMany(from("2001:db8:12:34::1"), counter);

    await expect(
      isTooMany(from("2001:db8:12:34:ffff::2"), counter)
    ).resolves.toBeTruthy();
    expect(asked).toStrictEqual(["2001:db8:12:34", "2001:db8:12:34"]);
  });

  it("counts nothing where nothing says where a request came from", async () => {
    const { asked, counter } = counting(0);

    await expect(isTooMany(from(null), counter)).resolves.toBeFalsy();
    expect(asked).toStrictEqual([]);
  });

  it("says when to ask again, to a request that is one too many", async () => {
    const answer = tooMany();

    expect(answer.status).toBe(429);
    expect(answer.headers.get("Retry-After")).toBe("60");
    expect(answer.headers.get("Cache-Control")).toBe("no-store");
    await expect(answer.text()).resolves.toBe("Too many requests");
  });
});
