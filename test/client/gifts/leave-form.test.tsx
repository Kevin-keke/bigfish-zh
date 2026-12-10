import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";

import { act } from "react";

import { LeaveForm } from "../../../src/client/gifts/leave-form.tsx";
import { REFUSALS } from "../../../src/client/gifts/words.ts";
import type { GiftKind } from "../../../src/world/gifts.ts";
import { PICTURE_TYPE, TOKEN_FIELD } from "../../../src/world/gifts.ts";
import type {
  GiftAnswer,
  GiftRefusal,
  OwnGift,
} from "../../../src/world/pages.ts";
import type { Serve } from "../page.ts";
import { asked, draw, press, serve, settle, type, withPage } from "../page.ts";
import type { Checks } from "./person-check-stand-in.ts";
import { loadCheck, pass, unloadCheck } from "./person-check-stand-in.ts";

withPage();

const SITE_KEY = "a-site-key-of-the-tests";

const UNREACHED = "无法联系上小岛。请稍后再试。";

/** How many times the form has said that something was left. */
let left = 0;

/** What the form said was left, each time, latest last. */
const handed: OwnGift[] = [];

const onLeft = (gift: OwnGift): void => {
  left += 1;
  handed.push(gift);
};

/** What a visitor fills in or chooses, found by the words of its label. */
const labelled = (within: HTMLElement, words: string): HTMLElement => {
  const label = [...within.querySelectorAll("label")].find(
    (each) => each.textContent === words
  );

  const found = document.querySelector<HTMLElement>(`[id="${label?.htmlFor}"]`);

  if (!found) {
    throw new Error(`Nothing on the form is labelled “${words}”.`);
  }

  return found;
};

/** A field that words are typed into. */
const wordsField = (
  within: HTMLElement,
  words: string
): HTMLInputElement | HTMLTextAreaElement => {
  const found = labelled(within, words);

  if (
    found instanceof HTMLInputElement ||
    found instanceof HTMLTextAreaElement
  ) {
    return found;
  }

  throw new Error(`“${words}” is not a field to type in.`);
};

/** The button that sends the form. */
const sendButton = (within: HTMLElement): HTMLButtonElement => {
  const found = within.querySelector<HTMLButtonElement>(
    'button[type="submit"]'
  );

  if (!found) {
    throw new Error("The form has no button to send it with.");
  }

  return found;
};

/** Whether the form is set to leave one kind of thing or the other. */
const isChosen = (within: HTMLElement, words: string): boolean => {
  const choice = labelled(within, words);

  return choice instanceof HTMLInputElement && choice.checked;
};

/** What the form tells the visitor about how leaving something went. */
const told = (within: HTMLElement): string =>
  within.querySelector("output")?.textContent ?? "";

/** The picture the form shows a visitor of what they chose, if it shows one. */
const preview = (within: HTMLElement): HTMLImageElement | null =>
  within.querySelector<HTMLImageElement>('img[alt="你选中的图，将按此发送。"]');

/** Presses the button that sends the form, and waits for the answer. */
const leaveIt = async (within: HTMLElement): Promise<void> => {
  await act(async () => {
    await press(sendButton(within));
    await settle();
  });
};

/** Chooses files in the picture field, as a visitor does from their own. */
const chooseFiles = async (
  within: HTMLElement,
  files: File[]
): Promise<void> => {
  const input = labelled(within, "你的图片");
  Object.defineProperty(input, "files", { configurable: true, value: files });

  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
};

/** What a picture the page was given to show is made of, read as words. */
const wordsOf = async (
  shown: Blob | MediaSource | undefined
): Promise<string | null> =>
  shown instanceof Blob ? await shown.text() : null;

/** The picture in what was sent, if there is one. */
const pictureIn = (sent: Record<string, FormDataEntryValue>): File | null =>
  sent.picture instanceof File ? sent.picture : null;

/** A picture as a visitor has it: a big one, of some other kind. */
const chosen = (name: string): File =>
  new File([`${name}, as it was taken`], name, { type: "image/png" });

/** Each reason the island gives for not taking something, and its status. */
const REASONS: readonly (readonly [GiftRefusal, number])[] = [
  ["closed", 503],
  ["person", 403],
  ["empty", 400],
  ["picture", 400],
  ["unfit", 422],
  ["limit", 429],
  ["full", 429],
];

const STATUS: ReadonlyMap<GiftRefusal, number> = new Map(REASONS);

/** The island's answer to something it took. */
const taken = (kind: GiftKind): Response =>
  Response.json({
    gift: { fate: null, id: "gift-1", kind, leftAt: 1, place: "hollow" },
    ok: true,
  } satisfies GiftAnswer);

/** The island's answer to something it would not take. */
const refused = (why: GiftRefusal): Response =>
  Response.json({ ok: false, why } satisfies GiftAnswer, {
    status: STATUS.get(why),
  });

/** An answer that comes only when the test says so. */
interface Held {
  answer: Serve;
  give: (response: Response) => void;
}

const hold = (): Held => {
  const waiting: ((response: Response) => void)[] = [];

  return {
    answer: () =>
      // oxlint-disable-next-line promise/avoid-new -- the test gives it by hand.
      new Promise<Response>((resolve) => {
        waiting.push(resolve);
      }),
    give: (response) => {
      for (const resolve of waiting.splice(0)) {
        resolve(response);
      }
    },
  };
};

/** What a request to leave something carried, field by field. */
const sentIn = async (
  request: Request | undefined
): Promise<Record<string, FormDataEntryValue>> => {
  const form = await request?.formData();

  return Object.fromEntries(form ?? []);
};

/** The watches a test keeps on the browser, each lifted after the test. */
const lifts: (() => void)[] = [];

/**
 * Watches the addresses the page makes to show pictures by, and the ones it
 * gives up. The browser goes on making them and giving them up as it does.
 */
const watchAddresses = () => {
  const made = spyOn(URL, "createObjectURL");
  const letGo = spyOn(URL, "revokeObjectURL");

  lifts.push(() => {
    made.mockRestore();
    letGo.mockRestore();
  });

  return { letGo, made };
};

/** What a browser reads and redraws a picture with, which the tests' has not. */
const PICTURE_TOOLS = ["createImageBitmap", "OffscreenCanvas"] as const;

type Tool = (typeof PICTURE_TOOLS)[number];

/** What was under those names before a test, to put back after it. */
const own = new Map<Tool, PropertyDescriptor | undefined>();

interface Saving {
  type: string;
}

/** A file as a browser has read it, which knows what it was called. */
const readAs = (file: File) => ({
  close: (): null => null,
  height: 600,
  name: file.name,
  width: 800,
});

/**
 * What a stand-in browser redraws a picture on. It draws nothing, and what
 * it saves is words: those the test gives for the file that was drawn.
 */
const canvasThat = (redraws: (drawn: string) => string) =>
  class {
    drawn = "";

    getContext() {
      return {
        drawImage: (bitmap: { name: string }): void => {
          this.drawn = bitmap.name;
        },
        fillRect: (): null => null,
        fillStyle: "",
      };
    }

    convertToBlob(saving: Saving): Promise<Blob> {
      return Promise.resolve(
        new Blob([redraws(this.drawn)], { type: saving.type })
      );
    }
  };

/** Gives the page a browser that redraws any file as the picture given. */
const redrawAs = (redrawn: string): void => {
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: (file: File) => Promise.resolve(readAs(file)),
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    value: canvasThat(() => redrawn),
  });
};

/**
 * Gives the page a browser that redraws each file under its own name, and
 * is slow over the one named: that one is not read until the test says so,
 * by calling what this gives back.
 */
const redrawSlowly = (slow: string): (() => void) => {
  const waiting: (() => void)[] = [];

  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: (file: File) =>
      file.name === slow
        ? // oxlint-disable-next-line promise/avoid-new -- the test lets it go by hand.
          new Promise((resolve) => {
            waiting.push(() => {
              resolve(readAs(file));
            });
          })
        : Promise.resolve(readAs(file)),
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    value: canvasThat((drawn) => `${drawn}, redrawn small`),
  });

  return () => {
    for (const read of waiting.splice(0)) {
      read();
    }
  };
};

/** Gives the page a browser that can make nothing of the file it is given. */
const readNothing = (): void => {
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: () => Promise.reject(new Error("That is not a picture.")),
  });
};

/** A form with a note written on it and a person proved, ready to send. */
const formWithNote = async (
  checks: Checks,
  note: string
): Promise<HTMLElement> => {
  const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
  await type(wordsField(within, "你的纸条"), note);
  await pass(checks, "proof-of-a-person");

  return within;
};

/** A form with a picture chosen and a person proved, ready to send. */
const formWithPicture = async (checks: Checks): Promise<HTMLElement> => {
  redrawAs("缩小后的图片");
  const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
  await press(labelled(within, "一张图片"));
  await chooseFiles(within, [chosen("holiday.png")]);
  await pass(checks, "proof-of-a-person");

  return within;
};

/** What a visitor is told when the island refuses a note for a reason. */
const toldWhenRefused = async (
  checks: Checks,
  why: GiftRefusal
): Promise<[GiftRefusal, string]> => {
  serve(() => refused(why));
  const within = await formWithNote(checks, "A note from the tests.");
  await leaveIt(within);
  const said = told(within);
  await draw(null, within);

  return [why, said];
};

beforeEach(() => {
  for (const name of PICTURE_TOOLS) {
    own.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
});

afterEach(() => {
  unloadCheck();
  left = 0;
  handed.length = 0;

  for (const lift of lifts.splice(0)) {
    lift();
  }

  for (const [name, was] of own) {
    if (was) {
      Object.defineProperty(globalThis, name, was);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
});

describe("the form a visitor leaves a note with", () => {
  it("begins as a note with nothing written, which cannot be sent", async () => {
    loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);

    expect(isChosen(within, "一张纸条")).toBeTruthy();
    expect(wordsField(within, "你的纸条").value).toBe("");
    expect(within.textContent).toContain("还能写 140 个字符");
    expect(sendButton(within).textContent).toBe("留在岛上");
    expect(sendButton(within).disabled).toBeTruthy();
  });

  it("says who checks what is left, and what the site keeps", async () => {
    loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    const name = wordsField(within, "你的名字");

    expect(within.textContent).toContain(
      "纸条和图片会先发送给 OpenAI 检查，然后 Bigfish 才能看到。"
    );
    expect(within.textContent).toContain("本站只保留一个 cookie");
    expect(within.textContent).toContain("留空就是「一位访客」。");
    expect(name.getAttribute("placeholder")).toBe("一位访客");
  });

  it("counts down the room left as a note is written", async () => {
    loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await type(wordsField(within, "你的纸条"), "Hello");

    expect(within.textContent).toContain("还能写 135 个字符");
    expect(wordsField(within, "你的纸条").maxLength).toBe(140);
    expect(wordsField(within, "你的名字").maxLength).toBe(24);
  });

  it("says there is room for one character more, not for one characters", async () => {
    loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await type(wordsField(within, "你的纸条"), "a".repeat(139));

    expect(within.textContent).toContain("还能写 1 个字符");
    expect(within.textContent).not.toContain("1 characters left");
  });

  it("can be sent once there is a note and proof of a person", async () => {
    const checks = loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await type(wordsField(within, "你的纸条"), "Hello");
    const unproved = sendButton(within).disabled;
    await pass(checks, "proof-of-a-person");
    const proved = sendButton(within).disabled;
    await type(wordsField(within, "你的纸条"), "   ");

    expect(checks.shown[0]?.asked.sitekey).toBe(SITE_KEY);
    expect(unproved).toBeTruthy();
    expect(proved).toBeFalsy();
    expect(sendButton(within).disabled).toBeTruthy();
  });

  it("is sent to the island with the name given and the proof of a person", async () => {
    const checks = loadCheck();
    serve(() => taken("note"));
    const within = await formWithNote(checks, "A note from the tests.");
    await type(wordsField(within, "你的名字"), "Sam");
    await leaveIt(within);
    const [request] = asked;

    expect(asked).toHaveLength(1);
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("http://localhost/api/gifts");
    expect(await sentIn(request)).toStrictEqual({
      [TOKEN_FIELD]: "proof-of-a-person",
      kind: "note",
      name: "Sam",
      note: "A note from the tests.",
    });
  });

  it("says where the note went once the island has taken it", async () => {
    const checks = loadCheck();
    serve(() => taken("note"));
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);

    expect(told(within)).toBe(
      "一张纸条已经放进洼地的邮箱。Bigfish 下次回家醒来时会看。"
    );
    expect(wordsField(within, "你的纸条").value).toBe("");
    expect(left).toBe(1);
  });

  it("hands on what was left, as the island gave it back", async () => {
    const checks = loadCheck();
    serve(() => taken("note"));
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);

    expect(handed.map(({ kind, place }) => [kind, place])).toStrictEqual([
      ["note", "hollow"],
    ]);
  });

  it("says it is being left while the island has yet to answer", async () => {
    const checks = loadCheck();
    const held = hold();
    serve(held.answer);
    const within = await formWithNote(checks, "A note from the tests.");
    await press(sendButton(within));
    const waiting = sendButton(within).textContent;
    const stopped = sendButton(within).disabled;
    held.give(taken("note"));
    await settle();

    expect(waiting).toBe("正在留下…");
    expect(stopped).toBeTruthy();
    expect(told(within)).toContain("一张纸条已经放进洼地的邮箱");
    expect(sendButton(within).textContent).toBe("留在岛上");
  });

  it("asks for proof of a person afresh after each try, as it can be used once", async () => {
    const checks = loadCheck();
    serve(() => refused("unfit"));
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);
    const spent = sendButton(within).disabled;
    await pass(checks, "more-proof");
    await leaveIt(within);
    const second = await sentIn(asked[1]);

    expect(checks.removed).toStrictEqual(["check-1", "check-2"]);
    expect(checks.shown).toHaveLength(3);
    expect(spent).toBeTruthy();
    expect(second[TOKEN_FIELD]).toBe("more-proof");
  });
});

describe("a note the island will not take", () => {
  it("is answered with the reason, in a sentence, whatever the reason", async () => {
    const checks = loadCheck();
    const said: [GiftRefusal, string][] = [];

    for (const [why] of REASONS) {
      // oxlint-disable-next-line no-await-in-loop -- one form is sent at a time.
      said.push(await toldWhenRefused(checks, why));
    }

    expect(Object.fromEntries(said)).toStrictEqual(REFUSALS);
  });

  it("stays on the form to be put right, and nothing is said to have been left", async () => {
    const checks = loadCheck();
    serve(() => refused("limit"));
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);

    expect(told(within)).toBe("现在不能再从这里留东西了。过一天再试。");
    expect(wordsField(within, "你的纸条").value).toBe("A note from the tests.");
    expect(left).toBe(0);
  });

  it("is told so when the island cannot be reached", async () => {
    const checks = loadCheck();
    serve(() => {
      throw new Error("The island is away.");
    });
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);

    expect(told(within)).toBe(UNREACHED);
    expect(wordsField(within, "你的纸条").value).toBe("A note from the tests.");
    expect(left).toBe(0);
  });

  it("is told the same when what comes back is not the island's answer", async () => {
    const checks = loadCheck();
    serve(() => new Response("<h1>Bad gateway</h1>", { status: 502 }));
    const within = await formWithNote(checks, "A note from the tests.");
    await leaveIt(within);

    expect(told(within)).toBe(UNREACHED);
    expect(sendButton(within).textContent).toBe("留在岛上");
  });
});

describe("the form a visitor leaves a picture with", () => {
  it("asks for a picture in place of a note, and for a note again", async () => {
    loadCheck();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await press(labelled(within, "一张图片"));
    const picture = labelled(within, "你的图片");
    const hint = within.textContent;
    const chose = isChosen(within, "一张图片");
    await press(labelled(within, "一张纸条"));

    expect(chose).toBeTruthy();
    expect(picture.getAttribute("type")).toBe("file");
    expect(hint).toContain("发送前会先缩小");
    expect(hint).not.toContain("characters left");
    expect(wordsField(within, "你的纸条").value).toBe("");
  });

  it("shows the picture as it will be sent, and can then be sent", async () => {
    const checks = loadCheck();
    const { made } = watchAddresses();
    redrawAs("缩小后的图片");
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await press(labelled(within, "一张图片"));
    await pass(checks, "proof-of-a-person");
    const empty = sendButton(within).disabled;
    await chooseFiles(within, [chosen("holiday.png")]);
    const shown = await wordsOf(made.mock.calls[0]?.[0]);

    expect(empty).toBeTruthy();
    expect(shown).toBe("缩小后的图片");
    expect(preview(within)?.src).toStartWith("blob:");
    expect(made.mock.results[0]?.value).toBe(preview(within)?.src);
    expect(sendButton(within).disabled).toBeFalsy();
  });

  it("sends the picture as it was redrawn, never as it was chosen", async () => {
    const checks = loadCheck();
    serve(() => taken("picture"));
    const within = await formWithPicture(checks);
    await type(wordsField(within, "你的名字"), "Sam");
    await leaveIt(within);
    const sent = await sentIn(asked[0]);
    const picture = pictureIn(sent);
    const redrawn = await picture?.text();

    expect(Object.keys(sent).toSorted()).toStrictEqual([
      TOKEN_FIELD,
      "kind",
      "name",
      "picture",
    ]);
    expect(sent.kind).toBe("picture");
    expect(picture?.type).toBe(PICTURE_TYPE);
    expect(redrawn).toBe("缩小后的图片");
  });

  it("says where the picture went, and is ready for another", async () => {
    const checks = loadCheck();
    const { letGo } = watchAddresses();
    serve(() => taken("picture"));
    const within = await formWithPicture(checks);
    const shown = preview(within)?.src;
    await leaveIt(within);

    expect(told(within)).toBe(
      "一张图片已经放进洼地的邮箱。Bigfish 下次回家醒来时会看。"
    );
    expect(preview(within)).toBeNull();
    expect(letGo.mock.calls).toStrictEqual([[shown ?? ""]]);
    expect(sendButton(within).disabled).toBeTruthy();
    expect(left).toBe(1);
  });

  it("says so when the picture cannot be read, and cannot be sent", async () => {
    const checks = loadCheck();
    readNothing();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await press(labelled(within, "一张图片"));
    await pass(checks, "proof-of-a-person");
    await chooseFiles(within, [chosen("notes.txt")]);

    expect(within.textContent).toContain("那张图片读不出来。换一张试试。");
    expect(preview(within)).toBeNull();
    expect(sendButton(within).disabled).toBeTruthy();
  });

  it("takes another picture after one that could not be read", async () => {
    const checks = loadCheck();
    readNothing();
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await press(labelled(within, "一张图片"));
    await pass(checks, "proof-of-a-person");
    await chooseFiles(within, [chosen("notes.txt")]);
    redrawAs("缩小后的图片");
    await chooseFiles(within, [chosen("holiday.png")]);

    expect(within.textContent).not.toContain("无法读取");
    expect(preview(within)?.src).toStartWith("blob:");
    expect(sendButton(within).disabled).toBeFalsy();
  });

  it("shows another picture in place of the first when one is chosen", async () => {
    const checks = loadCheck();
    const { letGo, made } = watchAddresses();
    const within = await formWithPicture(checks);
    const first = preview(within)?.src;
    redrawAs("another picture, redrawn small");
    await chooseFiles(within, [chosen("garden.png")]);
    const second = await wordsOf(made.mock.calls[1]?.[0]);

    expect(letGo.mock.calls).toStrictEqual([[first ?? ""]]);
    expect(second).toBe("another picture, redrawn small");
    expect(made.mock.results[1]?.value).toBe(preview(within)?.src);
    expect(preview(within)?.src).not.toBe(first);
  });

  it("keeps the picture chosen last, though one chosen before it is redrawn after", async () => {
    loadCheck();
    const { made } = watchAddresses();
    const finish = redrawSlowly("big.png");
    const within = await draw(<LeaveForm onLeft={onLeft} siteKey={SITE_KEY} />);
    await press(labelled(within, "一张图片"));
    await chooseFiles(within, [chosen("big.png")]);
    await chooseFiles(within, [chosen("small.png")]);
    await act(async () => {
      finish();
      await settle();
    });
    const shown = await wordsOf(made.mock.calls.at(-1)?.[0]);

    expect(made).toHaveBeenCalledTimes(1);
    expect(shown).toBe("small.png, redrawn small");
    expect(made.mock.results[0]?.value).toBe(preview(within)?.src);
  });

  it("gives up the address of a picture still chosen when the form is put away", async () => {
    const checks = loadCheck();
    const { letGo } = watchAddresses();
    const within = await formWithPicture(checks);
    const shown = preview(within)?.src;
    await draw(null, within);

    expect(shown).toStartWith("blob:");
    expect(letGo.mock.calls).toStrictEqual([[shown ?? ""]]);
  });

  it("gives up no address when it is put away with no picture chosen", async () => {
    const checks = loadCheck();
    const { letGo } = watchAddresses();
    const within = await formWithNote(checks, "A note from the tests.");
    await draw(null, within);

    expect(letGo.mock.calls).toStrictEqual([]);
  });

  it("shows no picture, and cannot be sent, once none is chosen", async () => {
    const checks = loadCheck();
    const within = await formWithPicture(checks);
    await chooseFiles(within, []);

    expect(preview(within)).toBeNull();
    expect(sendButton(within).disabled).toBeTruthy();
    expect(within.textContent).toContain("发送前会先缩小");
  });
});
