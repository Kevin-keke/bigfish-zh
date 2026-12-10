import { describe, expect, it } from "bun:test";

import { Tip } from "../../../src/client/hud/tip.tsx";
import { draw, withPage } from "../page.ts";
import { found } from "./on-the-page.ts";

withPage();

describe("the name that shows by an icon", () => {
  it("says what it was given to say", async () => {
    const within = await draw(<Tip side="below">Sound is off</Tip>);

    expect(within.textContent).toBe("Sound is off");
  });

  it("is kept from a screen reader, which has the icon's own label", async () => {
    const within = await draw(<Tip side="below">Sound is off</Tip>);
    const tip = found(within.querySelector("p"));

    expect(tip.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows on the side it was asked to, in the middle unless told an end", async () => {
    const within = await draw(<Tip side="above">Belly</Tip>);
    const tip = found(within.querySelector("p"));

    expect(tip.dataset.side).toBe("above");
    expect(tip.dataset.edge).toBeUndefined();
  });

  it("lines up with the end of the thing it names when told which", async () => {
    const within = await draw(
      <Tip edge="page-end" side="below">
        Support Bigfish
      </Tip>
    );

    const tip = found(within.querySelector("p"));

    expect(tip.dataset.side).toBe("below");
    expect(tip.dataset.edge).toBe("page-end");
  });
});
