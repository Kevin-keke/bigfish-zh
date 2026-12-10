import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
} from "three";
import type { Material } from "three";

import type { GiftOnMap } from "../../world/gifts.ts";
import { waitingIn } from "../../world/gifts.ts";
import { PLACES } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { buildFerry } from "./ferry.ts";
import type { Ferry } from "./ferry.ts";
import type { Ground } from "./ground.ts";
import { toGround } from "./island.ts";
import { add, beam, box, createForm, toGeometry, triangle } from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { GIFTS_AT, LETTERBOX_AT, PAPER_BOAT_AT, RADIO_AT } from "./layout.ts";
import { LETTERBOX_TOP, letterboxForm } from "./letterbox.ts";
import { TAU } from "./maths.ts";
import {
  PAPER,
  STONE_PALE,
  TERRACOTTA,
  TIMBER,
  blend,
  shade,
} from "./palette.ts";
import type { Rgb } from "./palette.ts";
import type { Staged } from "./staging.ts";

/**
 * The things on the island that come and go: the ferry, a paper boat on the
 * water, what visitors have left, the z's of a sleeper, the notes from the
 * radio and the rings round a paddler's feet.
 */

export interface Living {
  pikku: Staged;
  /** Where the ferry is and which way it points, or null when there is none. */
  ferry: Ferry | null;
  /** What visitors have left that is on the island now. */
  gifts: readonly GiftOnMap[];
  /** How high the sea stands above its middle height, in metres. */
  sea: number;
}

export interface Life {
  group: Group;
  /** Moves everything on. */
  update: (living: Living, seconds: number) => void;
}

const both = (into: Form, a: Vec, b: Vec, c: Vec, colour: Rgb): void => {
  triangle(into, a, b, c, colour);
  triangle(into, a, c, b, shade(colour, 0.9));
};

/** A boat folded from a sheet of paper, bigger than a real one would be. */
const paperBoat = (): Form => {
  const form = createForm();
  const bow: Vec = [0.5, 0.24, 0];
  const stern: Vec = [-0.5, 0.24, 0];
  const keelFore: Vec = [0.22, -0.02, 0];
  const keelAft: Vec = [-0.22, -0.02, 0];
  const peak: Vec = [0, 0.5, 0];

  for (const side of [-1, 1]) {
    const rail: Vec = [0, 0.17, side * 0.2];
    both(form, bow, rail, keelFore, PAPER);
    both(form, rail, keelAft, keelFore, shade(PAPER, 0.95));
    both(form, rail, stern, keelAft, PAPER);
    both(form, [0.2, 0.15, 0], rail, peak, shade(PAPER, 0.97));
    both(form, rail, [-0.2, 0.15, 0], peak, shade(PAPER, 0.92));
  }

  return form;
};

/** How many of the things Bigfish kept at one place are drawn, in rows of three. */
const DRAWN_PER_PLACE = 6;
const IN_A_ROW = 3;

/** A note in its envelope, or a picture in its frame, on the ground. */
const giftForm = (into: Form, gift: GiftOnMap, at: Vec, turn: number): void => {
  const fade = gift.state === "kept" ? 0.45 : 0;
  const paper = blend(PAPER, STONE_PALE, fade);
  const trim = blend(TERRACOTTA, STONE_PALE, fade);
  const [x, y, z] = at;

  if (gift.kind === "note") {
    box(into, [x, y, z], [0.36, 0.035, 0.25], paper, turn);
    box(into, [x, y + 0.035, z], [0.09, 0.012, 0.09], trim, turn);

    return;
  }

  const lean: Vec = [
    x + Math.sin(turn) * 0.1,
    y + 0.3,
    z + Math.cos(turn) * 0.1,
  ];

  box(
    into,
    [x, y, z],
    [0.4, 0.34, 0.04],
    blend(TIMBER, STONE_PALE, fade),
    turn
  );
  box(
    into,
    [x - Math.sin(turn) * 0.022, y + 0.05, z - Math.cos(turn) * 0.022],
    [0.3, 0.24, 0.01],
    paper,
    turn
  );
  beam(into, [x, y + 0.3, z], [lean[0], y, lean[2] + 0.12], 0.03, trim);
};

interface Stood {
  at: Vec;
  /** How far round the upright it is turned. */
  turn: number;
}

/** Where the letterbox stands on the ground, and which way it is turned. */
const letterboxOn = (ground: Ground): Stood => {
  const { at, facing } = LETTERBOX_AT;
  const spot = toGround(at);
  const towards = toGround(facing);

  return {
    at: [spot.x, ground.heightAt(spot.x, spot.z), spot.z],
    // A turn of nothing has its mouth towards +z.
    turn: Math.atan2(towards.x - spot.x, towards.z - spot.z),
  };
};

/**
 * The gifts as one form: the letterbox with what is waiting in it, and what
 * Bigfish kept lying near the place it was found at.
 */
const giftsForm = (ground: Ground, gifts: readonly GiftOnMap[]): Form => {
  const form = createForm();
  const drawn = new Map<string, number>();
  const stood = letterboxOn(ground);

  add(
    form,
    letterboxForm(waitingIn(gifts)),
    new Matrix4().makeRotationY(stood.turn).setPosition(...stood.at)
  );

  for (const gift of gifts) {
    const count = drawn.get(gift.place) ?? 0;

    if (gift.state === "kept" && count < DRAWN_PER_PLACE) {
      drawn.set(gift.place, count + 1);
      const base = GIFTS_AT[gift.place] ?? PLACES[gift.place];
      const along = count % IN_A_ROW;

      const spot = toGround({
        x: base.x + (along - 1) * 2.6,
        y: base.y + (along % 2) * 2.2 + Math.floor(count / IN_A_ROW) * 3.4,
      });

      giftForm(
        form,
        gift,
        [spot.x, ground.heightAt(spot.x, spot.z), spot.z],
        hashUnit(count, 5) * 1.2 - 0.6
      );
    }
  }

  return form;
};

const GLYPH_PX = 96;

/** The letters are the page's own, in its heaviest cut. */
const GLYPH_FONT = `800 ${GLYPH_PX * 0.8}px "Allo", sans-serif`;

/** A letter or a sign as a picture that always faces the camera. */
const glyphMaterial = (glyph: string): SpriteMaterial => {
  const canvas = document.createElement("canvas");
  canvas.width = GLYPH_PX;
  canvas.height = GLYPH_PX;
  const texture = new CanvasTexture(canvas);

  const draw = (): void => {
    const context = canvas.getContext("2d");

    if (context) {
      context.clearRect(0, 0, GLYPH_PX, GLYPH_PX);
      context.font = GLYPH_FONT;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = "#ffffff";
      context.fillText(glyph, GLYPH_PX / 2, GLYPH_PX / 2);
      texture.needsUpdate = true;
    }
  };

  draw();

  // The page's letters may not have arrived yet, and until they have it is
  // drawn in whatever the browser has to hand. It is drawn again once they do.
  const arrived = async (): Promise<void> => {
    await document.fonts.load(GLYPH_FONT);
    draw();
  };

  arrived().catch(() => {
    // Without them the letter stays as it was first drawn.
  });

  return new SpriteMaterial({
    // Drawn over everything: a letter half hidden behind a tree trunk reads
    // as a mistake, and these are a sign to the visitor more than a thing
    // in the world.
    depthTest: false,
    depthWrite: false,
    fog: false,
    map: texture,
    transparent: true,
  });
};

/** A place in the drawing order after everything else in the scene. */
const OVER_ALL = 1000;

/** How big the tag over the letterbox is drawn, in pixels, and in metres. */
const TAG_PX = 128;
const TAG_SIZE = 0.4;

/** How far over the top of the letterbox the middle of the tag floats. */
const TAG_OVER = 0.42;

/** The interface's paper and ink, which the tag is cut from. */
const TAG_PAPER = "#f8e2bb";
const TAG_INK = "#482434";
const TAG_SHADOW = "rgb(72 36 52 / 0.28)";

/** One figure fills the tag, and two have to be smaller to fit. */
const tagFont = (figures: number): string =>
  `800 ${TAG_PX * (figures > 1 ? 0.5 : 0.64)}px "Allo", sans-serif`;

interface Tag {
  sprite: Sprite;
  /** Shows how many things are in the letterbox, and nothing for none. */
  show: (count: number) => void;
}

/**
 * A round paper tag with a number on it, which always faces the camera: how
 * many things are waiting in the letterbox. It is a sign to the visitor, so
 * like the letters that drift up it is drawn over everything.
 */
const createTag = (): Tag => {
  const canvas = document.createElement("canvas");
  canvas.width = TAG_PX;
  canvas.height = TAG_PX;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  let shown = 0;

  const draw = (): void => {
    const context = canvas.getContext("2d");

    if (!context) {
      return;
    }

    const middle = TAG_PX / 2;
    const written = String(shown);
    context.clearRect(0, 0, TAG_PX, TAG_PX);
    context.fillStyle = TAG_SHADOW;
    context.beginPath();
    context.arc(middle, middle + 5, middle - 8, 0, TAU);
    context.fill();
    context.fillStyle = TAG_PAPER;
    context.beginPath();
    context.arc(middle, middle - 2, middle - 8, 0, TAU);
    context.fill();
    context.font = tagFont(written.length);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = TAG_INK;
    context.fillText(written, middle, middle + 2);
    texture.needsUpdate = true;
  };

  // As with the letters, it is drawn again once the page's own have arrived.
  const arrived = async (): Promise<void> => {
    await document.fonts.load(tagFont(1));
    draw();
  };

  arrived().catch(() => {
    // Without them the number stays as it was first drawn.
  });

  const sprite = new Sprite(
    new SpriteMaterial({
      depthTest: false,
      depthWrite: false,
      fog: false,
      map: texture,
      toneMapped: false,
      transparent: true,
    })
  );

  sprite.renderOrder = OVER_ALL;
  sprite.scale.set(TAG_SIZE, TAG_SIZE, TAG_SIZE);
  sprite.visible = false;

  return {
    show: (count) => {
      sprite.visible = count > 0;

      if (count > 0 && count !== shown) {
        shown = count;
        draw();
      }
    },
    sprite,
  };
};

/** How many letters drift up at once, and how long each takes. */
const FLOATING = 3;
const FLOAT_SECONDS = 2.6;

/** How many rings spread round a paddler, and how long each takes. */
const RIPPLES = 2;
const RIPPLE_SECONDS = 1.8;

const NAPPING: ReadonlySet<string> = new Set(["nap", "sleeping"]);

export const createLife = (ground: Ground, matte: Material): Life => {
  const group = new Group();

  const ferryForm = createForm();
  const ferryGlass = createForm();
  buildFerry(ferryForm, ferryGlass);
  const ferry = new Group();
  const hull = new Mesh(toGeometry(ferryForm), matte);
  hull.castShadow = true;
  ferry.add(hull, new Mesh(toGeometry(ferryGlass), matte));
  ferry.visible = false;

  const boat = new Mesh(toGeometry(paperBoat()), matte);
  boat.castShadow = true;
  const boatHome = toGround(PAPER_BOAT_AT);

  // The letterbox is there with nothing left at all, so it is built the
  // first time round whatever there is.
  let giftsKey: string | null = null;
  const gifts = new Mesh(new BufferGeometry(), matte);
  gifts.castShadow = true;
  gifts.receiveShadow = true;

  const sleep = glyphMaterial("z");
  const tune = glyphMaterial("♪");

  const floating = Array.from({ length: FLOATING }, () => {
    const sprite = new Sprite(sleep);
    // After everything else, which is what lets it be seen through a tree.
    sprite.renderOrder = OVER_ALL;

    return sprite;
  });

  const ripples = Array.from({ length: RIPPLES }, () => {
    const ring = new Mesh(
      new RingGeometry(0.92, 1, 20),
      new MeshBasicMaterial({
        color: new Color(1, 1, 1),
        depthWrite: false,
        transparent: true,
      })
    );

    ring.rotation.x = -Math.PI / 2;

    return ring;
  });

  const tag = createTag();
  const stood = letterboxOn(ground);
  tag.sprite.position.set(
    stood.at[0],
    stood.at[1] + LETTERBOX_TOP + TAG_OVER,
    stood.at[2]
  );

  group.add(ferry, boat, gifts, tag.sprite, ...floating, ...ripples);

  const moveFerry = (at: Ferry | null, seconds: number, sea: number): void => {
    ferry.visible = at !== null;

    if (at) {
      const spot = toGround(at);
      ferry.position.set(spot.x, sea + Math.sin(seconds * 1.3) * 0.04, spot.z);
      // The scene turns the other way round the upright from the map.
      ferry.rotation.y = -at.heading;
      ferry.rotation.z = Math.sin(seconds * 0.9) * 0.012;
    }
  };

  const moveBoat = (seconds: number, sea: number): void => {
    boat.position.set(
      boatHome.x + Math.cos(seconds / 9) * 0.7,
      sea + Math.sin(seconds * 1.7) * 0.02,
      boatHome.z + Math.sin(seconds / 7) * 0.5
    );
    boat.rotation.y = seconds / 11;
    boat.rotation.z = Math.sin(seconds * 1.1) * 0.05;
  };

  const layGifts = (left: readonly GiftOnMap[]): void => {
    const key = left.map((gift) => `${gift.id}:${gift.state}`).join(",");

    if (key !== giftsKey) {
      giftsKey = key;
      gifts.geometry.dispose();
      gifts.geometry = toGeometry(giftsForm(ground, left));
      tag.show(waitingIn(left));
    }
  };

  /** Where letters drift up from, or null when there are none. */
  const sourceOf = (
    pikku: Staged
  ): { at: Vec; material: SpriteMaterial } | null => {
    const spot = toGround(pikku.at);
    const y = ground.standingAt(spot.x, spot.z);

    if (pikku.stance === "curled" && NAPPING.has(pikku.kind)) {
      return { at: [spot.x, y + 0.75, spot.z], material: sleep };
    }

    if (pikku.kind === "listen" && pikku.stance !== "walking") {
      const radio = toGround(RADIO_AT);

      return {
        at: [radio.x, ground.heightAt(radio.x, radio.z) + 1.25, radio.z],
        material: tune,
      };
    }

    return null;
  };

  const floatGlyphs = (pikku: Staged, seconds: number): void => {
    const source = sourceOf(pikku);

    for (const [index, sprite] of floating.entries()) {
      sprite.visible = source !== null && seconds > 0;

      if (source) {
        const rise = (seconds / FLOAT_SECONDS + index / FLOATING) % 1;
        sprite.material = source.material;
        sprite.material.opacity = 1;
        sprite.position.set(
          source.at[0] + Math.sin(rise * TAU) * 0.08,
          source.at[1] + rise * 0.9,
          source.at[2] + rise * 0.25
        );
        const size = (0.16 + rise * 0.2) * Math.sin(rise * Math.PI) ** 0.35;
        sprite.scale.set(size, size, size);
      }
    }
  };

  const spreadRipples = (pikku: Staged, seconds: number, sea: number): void => {
    const spot = toGround(pikku.at);

    const wading =
      seconds > 0 &&
      ground.heightAt(spot.x, spot.z) < sea - 0.05 &&
      ground.standingAt(spot.x, spot.z) < sea;

    for (const [index, ring] of ripples.entries()) {
      ring.visible = wading;

      if (wading) {
        const spread = (seconds / RIPPLE_SECONDS + index / RIPPLES) % 1;
        const size = 0.5 + spread * 1.1;
        ring.position.set(spot.x, sea + 0.02, spot.z);
        ring.scale.set(size, size, size);
        ring.material.opacity = (1 - spread) * 0.6;
      }
    }
  };

  // Stand everything where it starts.
  moveBoat(0, 0);

  return {
    group,
    update: (living, seconds) => {
      moveFerry(living.ferry, seconds, living.sea);
      moveBoat(seconds, living.sea);
      layGifts(living.gifts);
      floatGlyphs(living.pikku, seconds);
      spreadRipples(living.pikku, seconds, living.sea);
    },
  };
};
