import {
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { BufferGeometry } from "three";

import type { GiftOnMap } from "../../world/gifts.ts";
import type { Point } from "../../world/map.ts";
import type { Weather } from "../../world/weather.ts";
import type { Year } from "../../world/year.ts";
import { createAnimals } from "./animals.ts";
import { createRig, fieldFor, sideAt } from "./camera.ts";
import type { Framing, Rig } from "./camera.ts";
import { createClouds } from "./clouds.ts";
import { createCritters } from "./critters.ts";
import type { Ferry } from "./ferry.ts";
import { FISH_SEEN, createFish } from "./fish.ts";
import { grassMaterial, growGrass } from "./grass.ts";
import { TIDE_REACH, createGround } from "./ground.ts";
import type { Ear } from "./hearing.ts";
import { METRES_PER_UNIT, toGround, toMap } from "./island.ts";
import { hauntWatchedFrom } from "./layout.ts";
import { createLife } from "./life.ts";
import { heatAt, lightAt, shaftsAt } from "./light.ts";
import type { Light, MoonFace } from "./light.ts";
import { approach, clamp, mix, smoothstep, turnBetween } from "./maths.ts";
import { createMirror } from "./mirror.ts";
import { LAMP_GLASS } from "./palette.ts";
import { createPicture } from "./picture.ts";
import type { Moment } from "./picture.ts";
import { createBigfish } from "./pikku.ts";
import { QUALITIES } from "./quality.ts";
import type { Tier } from "./quality.ts";
import { createRain } from "./rain.ts";
import { buildScenery } from "./scenery.ts";
import { createSizing } from "./sizing.ts";
import { createSky } from "./sky.ts";
import type { Staged } from "./staging.ts";
import { buildTerrain } from "./terrain.ts";
import { createWater } from "./water.ts";
import { createWind } from "./wind.ts";

/**
 * The island as a scene: the ground, the sea and the sky, the one sun over
 * them, and Bigfish. It is built once, and then each frame it is told what the
 * world is like and draws it.
 */

/** Everything a frame needs to know about the world. */
export interface View {
  /** The hour on Bigfish's clock. */
  hour: number;
  weather: Weather;
  pikku: Staged;
  /** Where the ferry is and which way it points, or null when there is none. */
  ferry: Ferry | null;
  /** What visitors have left that is on the island now. */
  gifts: readonly GiftOnMap[];
  /** How high the tide is, from -1 at the lowest there is to 1 at the highest. */
  tide: number;
  /** The moon as it is tonight. */
  moon: MoonFace;
  /**
   * Whether the visitor's system asks for less motion. What is alive moves
   * all the same, since that is what there is to see, and a Bigfish that
   * slides along with its legs still looks broken. What is held is what
   * moves all over the picture only to give the place its air: nothing
   * sways in the wind, the heat does not shimmer, the stars do not twinkle
   * and the camera does not drift back by itself.
   */
  calm: boolean;
}

/** Where a point on the map shows in the picture. */
export interface Seen {
  /** How far across and down the picture it is, from 0 to 1. */
  x: number;
  y: number;
  /** Whether it is in front of the camera and inside the picture. */
  inView: boolean;
  /** Whether it is in front of the camera at all. */
  ahead: boolean;
  /** How far the camera is from what it is looking at, in metres. */
  distance: number;
}

export interface Stage {
  /**
   * Takes it that the canvas has come to be another size on screen. The
   * picture is matched to it as its next frame is drawn, and never in
   * between, as that would leave the canvas empty until then.
   */
  resize: () => void;
  /**
   * Draws so many pixels for each one a page is measured in, or as many as
   * the screen and the tier allow if that is fewer. It is so from the next
   * frame drawn.
   */
  sharpen: (sharpness: number) => void;
  /**
   * Finds what the frame last drawn costs to draw, in seconds, by drawing
   * it a few times over and waiting for the graphics card to finish. The
   * picture stops for as long as that takes, so it is not for every frame.
   */
  time: () => number;
  /**
   * Draws one frame. `seconds` drives everything that moves on its own, and
   * has to keep going: held still, it stops the walk and shuts Bigfish's eyes
   * for as long as it is held. `elapsed` is how long it has been since the
   * last frame.
   */
  render: (view: View, seconds: number, elapsed: number) => void;
  /** The camera, for a visitor to move. */
  rig: Rig;
  /** Where a point on the map showed in the last frame drawn. */
  see: (point: Point, lift?: number) => Seen;
  /** Where the air just over Bigfish's head showed in the last frame drawn. */
  overhead: () => Seen;
  /** What the camera was trained on in the last frame drawn, and from how far. */
  ear: () => Ear;
  /**
   * Keeps so many pixels down the right of the picture clear of Bigfish, for
   * something laid over it there, by moving the whole picture over.
   */
  makeRoom: (right: number) => void;
  /** Lets go of everything the scene holds on the graphics card. */
  dispose: () => void;
}

/** How quickly the picture moves over to make room, each second. */
const MOVE_RATE = 7;

/**
 * Where a thought is hung: this far ahead of Bigfish's middle, and this high.
 * High enough that the tail of the bubble clears the top of the head, and the
 * face under it stays in sight.
 */
const HEAD_AHEAD = 0.34;
const HEAD_CLEAR = 1.34;

/** How far away the haze starts to hide things, and where it hides them. */
const HAZE_FROM = 260;
const HAZE_FULL = 2400;

/** The same, when the air is as thick with mist as it gets. */
const MIST_FROM = 6;
const MIST_FULL = 330;

/** How bright the sun's glitter on the water is, beside the sun itself. */
const GLITTER = 2.4;

/** A light is this many times its colour to light a thing its own colour. */
const FULL = Math.PI;

/** How brightly a lamp lights what is near it, and how far its light goes. */
const LAMP_POWER = 14;
const LAMP_REACH = 14;

/** How much the sea shows of what stands over it, seen from close by. */
const SHINE = 0.5;

/** How far back the camera is as that fades, and where it is gone. */
const SHINE_FROM = 50;
const SHINE_GONE = 120;

/**
 * How many times a frame is drawn to find what it costs. A card left idle
 * runs slowly to save power, so the first few only wake it, and the rest
 * are the ones timed.
 */
const WAKING = 3;
const TIMED = 5;
const MS_PER_SECOND = 1000;

/** The time, in seconds, as frames are given it. */
const clock = (): number => performance.now() / MS_PER_SECOND;

/** How far the sun stands off from what it lights, in metres. */
const SUN_DISTANCE = 300;

/** How quickly Bigfish turns to face a new way. */
const TURN_RATE = 5;

/** How far ahead and behind the ground is felt for its slope, in metres. */
const SLOPE_REACH = 0.4;

/** How far ahead of Bigfish the animals Bigfish is sat watching are, in metres. */
const watchedAhead = (staged: Staged, tide: number): number => {
  const watched =
    staged.kind === "watching" && staged.stance !== "walking"
      ? hauntWatchedFrom(staged.at, tide)
      : null;

  return watched
    ? Math.hypot(
        watched.haunt.at.x - staged.at.x,
        watched.haunt.at.y - staged.at.y
      ) * METRES_PER_UNIT
    : 0;
};

export const createStage = (
  canvas: HTMLCanvasElement,
  tier: Tier,
  year: Year
): Stage => {
  const quality = QUALITIES[tier];
  // A worked picture smooths its own edges, so the canvas need not.
  const renderer = new WebGLRenderer({ antialias: !quality.worked, canvas });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The world can be drawn twice in a frame, and its shadows are the same
  // both times, so they are asked for once a frame by hand.
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const backdrop = new Color();
  scene.background = backdrop;
  const haze = new Fog(0xff_ff_ff, HAZE_FROM, HAZE_FULL);
  scene.fog = haze;

  const camera = new PerspectiveCamera(fieldFor(1), 1, 0.3, 6000);
  const rig = createRig();

  const ground = createGround();
  const clouds = createClouds();
  scene.add(clouds.group);
  const matte = clouds.shade(new MeshLambertMaterial({ vertexColors: true }));
  const terrain = new Mesh(buildTerrain(ground), matte);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  scene.add(terrain);

  const scenery = buildScenery(ground, year);
  const things = new Mesh(scenery.solid, matte);
  things.receiveShadow = true;
  things.castShadow = true;

  const lit = new MeshLambertMaterial({
    emissive: new Color(...LAMP_GLASS),
    emissiveIntensity: 0,
    vertexColors: true,
  });

  const glass = new Mesh(scenery.glass, lit);

  const lamps = scenery.lamps.map(([x, y, z]) => {
    const lamp = new PointLight(new Color(...LAMP_GLASS), 0, LAMP_REACH, 2);
    lamp.position.set(x, y, z);

    return lamp;
  });

  // The lids over what floats put no colour down, only how near they are,
  // and are drawn after everything solid, the inside of a boat included. The
  // sea comes after them and is left out wherever one is nearer than it.
  const dry = new Mesh(
    scenery.dry,
    new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
  );

  dry.renderOrder = 1;

  // What floats is drawn apart from the rest, as it rides the tide.
  const afloat = new Mesh(scenery.afloat, matte);
  afloat.receiveShadow = true;
  afloat.castShadow = true;
  scene.add(things, glass, dry, afloat, ...lamps);

  // What grows is drawn apart from the rest, as it moves in the wind, and
  // so does the shadow it throws.
  const wind = createWind();

  const growth = new Mesh(
    scenery.growing,
    wind.sway(clouds.shade(new MeshLambertMaterial({ vertexColors: true })))
  );

  growth.receiveShadow = true;
  growth.castShadow = true;
  growth.customDepthMaterial = wind.sway(new MeshDepthMaterial());

  // A machine that cannot draw every shrub draws a share of them.
  const shrubs =
    scenery.growing.getAttribute("position").count - scenery.rooted;

  scenery.growing.setDrawRange(
    0,
    scenery.rooted + Math.floor((shrubs * quality.growth) / 3) * 3
  );

  const grass = growGrass(
    ground,
    wind.sway(clouds.shade(grassMaterial())),
    quality.growth
  );

  scene.add(growth, grass.tufts, grass.flowers);

  const life = createLife(ground, matte);
  scene.add(life.group);

  const rain = createRain(ground);
  scene.add(rain.lines);

  const mirror = createMirror();
  const water = createWater(ground, mirror);

  for (const sheet of [water.sea, water.pool]) {
    clouds.shade(sheet.material);
  }

  scene.add(water.sea, water.pool);

  const critters = createCritters(ground, year.bees);
  scene.add(critters.group);

  const animals = createAnimals(ground, matte);
  scene.add(animals.group);

  const fish = createFish(
    clouds.shade(
      new MeshLambertMaterial({
        opacity: FISH_SEEN,
        transparent: true,
        vertexColors: true,
      })
    )
  );

  scene.add(fish.mesh);

  const sky = createSky();
  scene.add(sky.group);

  const glow = new HemisphereLight(0xff_ff_ff, 0xff_ff_ff, FULL);
  const sun = new DirectionalLight(0xff_ff_ff, FULL);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadows, quality.shadows);
  sun.shadow.radius = 2.5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(glow, sun, sun.target);

  const pikku = createBigfish(clouds.shade);
  scene.add(pikku.group);

  const picture = createPicture(renderer, scene, camera, quality);
  // How many pixels are asked for to each of the page's. To begin with, all
  // there are.
  let sharpest = Number.POSITIVE_INFINITY;
  const pixel = new Uint8Array(4);
  // What the last frame was drawn with, to draw it again.
  let last: { shine: number; moment: Moment; sea: number } | null = null;
  let heading: number | null = null;

  let looking: Pick<Framing, "distance" | "target"> = {
    distance: 0,
    target: [0, 0, 0],
  };

  /** Where the point held in `seen` shows in the picture. */
  const inPicture = (): Seen => {
    seen.project(camera);

    return {
      ahead: seen.z < 1,
      distance: looking.distance,
      inView: seen.z < 1 && Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1,
      x: (seen.x + 1) / 2,
      y: (1 - seen.y) / 2,
    };
  };

  const seen = new Vector3();

  const sizing = createSizing();

  /** Makes the picture afresh for a size, which empties the canvas. */
  const remake = (width: number, height: number): void => {
    const sharpness = Math.min(
      window.devicePixelRatio || 1,
      quality.sharpness,
      sharpest
    );

    renderer.setPixelRatio(sharpness);
    renderer.setSize(width, height, false);
    mirror.resize(canvas.width, canvas.height);
    picture.resize(canvas.width, canvas.height, sharpness);
  };

  /**
   * Takes up the size the canvas has come to be, as a frame is about to be
   * drawn into it. The camera always looks at the size the canvas is, so a
   * picture that is being stretched for now still has nothing squashed.
   */
  const fit = (): void => {
    const fitting = sizing.due(clock());
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    if (fitting === "same" || width === 0 || height === 0) {
      return;
    }

    camera.aspect = width / height;
    camera.fov = fieldFor(camera.aspect);
    camera.updateProjectionMatrix();

    if (fitting === "remake") {
      remake(width, height);
    }
  };

  const light = (view: View, seconds: number): Light => {
    const now = lightAt(view.hour, view.weather, view.moon);
    glow.color.setRGB(...now.sky);
    glow.groundColor.setRGB(...now.bounce);
    sun.color.setRGB(...now.sun);
    sky.update(now, view.calm ? 0 : seconds);
    haze.color.setRGB(...now.horizon);
    haze.near = mix(HAZE_FROM, MIST_FROM, now.mist);
    haze.far = mix(HAZE_FULL, MIST_FULL, now.mist);
    lit.emissiveIntensity = now.lamps * 1.1;

    for (const lamp of lamps) {
      lamp.intensity = now.lamps * LAMP_POWER;
      lamp.visible = now.lamps > 0;
    }

    backdrop.setRGB(...now.horizon);
    const [x, y, z] = now.towardsSun;
    sun.position.set(
      sun.target.position.x + x * SUN_DISTANCE,
      sun.target.position.y + y * SUN_DISTANCE,
      sun.target.position.z + z * SUN_DISTANCE
    );

    return now;
  };

  const placeBigfish = (view: View, seconds: number, elapsed: number): void => {
    const spot = toGround(view.pikku.at);
    const y = ground.standingAt(spot.x, spot.z);
    // The scene turns the other way round the upright from the map.
    const wanted = -view.pikku.heading;
    heading =
      heading === null || elapsed <= 0
        ? wanted
        : heading + turnBetween(heading, wanted) * approach(TURN_RATE, elapsed);

    const ahead = ground.standingAt(
      spot.x + Math.cos(heading) * SLOPE_REACH,
      spot.z - Math.sin(heading) * SLOPE_REACH
    );

    const behind = ground.standingAt(
      spot.x - Math.cos(heading) * SLOPE_REACH,
      spot.z + Math.sin(heading) * SLOPE_REACH
    );

    pikku.group.position.set(spot.x, y, spot.z);
    pikku.group.rotation.y = heading;
    pikku.update(
      {
        kind: view.pikku.kind,
        slope: (ahead - behind) / (SLOPE_REACH * 2),
        stance: view.pikku.stance,
      },
      seconds,
      elapsed
    );
  };

  const frame = (view: View, elapsed: number): void => {
    const at = pikku.group.position;

    const framing = rig.frame(
      {
        ahead: watchedAhead(view.pikku, view.tide),
        heading: view.pikku.heading,
        side: sideAt(
          view.pikku.at,
          view.pikku.heading,
          view.pikku.stance === "walking"
        ),
        kept: view.calm,
        x: at.x,
        y: at.y,
        z: at.z,
      },
      elapsed,
      ground.heightAt,
      view.tide * TIDE_REACH
    );

    camera.position.set(...framing.position);
    camera.lookAt(...framing.target);
    camera.updateMatrixWorld();
    looking = framing;
    sky.group.position.copy(camera.position);

    // The sun's shadows are kept sharp around whatever is being looked at.
    const reach = clamp(framing.distance * 1.5 + 14, 22, 200);
    sun.target.position.set(...framing.target);
    const shade = sun.shadow.camera;
    shade.left = -reach;
    shade.right = reach;
    shade.top = reach;
    shade.bottom = -reach;
    shade.near = 1;
    shade.far = SUN_DISTANCE * 2;
    shade.updateProjectionMatrix();
  };

  // How much room is wanted down the right, and how much has been made.
  let room = 0;
  let made = 0;

  /**
   * Moves the picture over by half the room wanted, so that what was in the
   * middle is in the middle of what is left. Nothing changes size.
   */
  const moveOver = (elapsed: number): void => {
    const gap = room - made;
    made =
      Math.abs(gap) < 0.5 ? room : made + gap * approach(MOVE_RATE, elapsed);

    if (made === 0) {
      if (camera.view?.enabled) {
        camera.clearViewOffset();
      }

      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    camera.setViewOffset(width, height, made / 2, 0, width, height);
  };

  /** Draws what the sea shows: the world without its water or its sky. */
  const reflect = (sea: number): void => {
    grass.tufts.visible = false;
    grass.flowers.visible = false;
    water.sea.visible = false;
    water.pool.visible = false;
    sky.group.visible = false;
    // The fish are under the water, which shows only what is over it.
    fish.mesh.visible = false;
    scene.background = null;
    renderer.setClearAlpha(0);
    mirror.draw(renderer, scene, camera, sea);
    renderer.setClearAlpha(1);
    scene.background = backdrop;
    fish.mesh.visible = true;
    sky.group.visible = true;
    water.pool.visible = true;
    water.sea.visible = true;
    grass.tufts.visible = true;
    grass.flowers.visible = true;
  };

  // Whether the shadows have been drawn yet, for any frame.
  let shadowed = false;

  /** Puts the world, as it has been set out, on the screen. */
  const draw = (shine: number, moment: Moment, sea: number): void => {
    if (shine > 0) {
      // The mirror's picture leaves out the fish and the grass, and shadows
      // drawn with it would leave theirs out for the whole frame. So it
      // borrows the shadows of the frame before, which nobody can tell
      // apart, and the frame's own are drawn with everything there. Only
      // the first frame has none to borrow.
      renderer.shadowMap.needsUpdate = !shadowed;
      reflect(sea);
    }

    renderer.shadowMap.needsUpdate = true;
    picture.draw(moment);
    shadowed = true;
  };

  /** Waits for the card. Reading a pixel back is the one thing that does. */
  const settle = (): void => {
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };

  return {
    dispose: () => {
      clouds.dispose();
      critters.dispose();
      rain.dispose();
      mirror.dispose();
      picture.dispose();
      renderer.dispose();
      scene.traverse((thing) => {
        if (thing instanceof Mesh) {
          const geometry: BufferGeometry = thing.geometry;
          geometry.dispose();
        }
      });
    },
    makeRoom: (right) => {
      room = Math.max(0, right);
    },
    render: (view, seconds, elapsed) => {
      fit();
      moveOver(elapsed);
      placeBigfish(view, seconds, elapsed);
      frame(view, elapsed);
      const now = light(view, seconds);

      const shine =
        (quality.mirrored ? SHINE : 0) *
        (1 -
          smoothstep(
            (looking.distance - SHINE_FROM) / (SHINE_GONE - SHINE_FROM)
          ));

      // Everything on the water or in it goes up and down with the tide.
      const sea = view.tide * TIDE_REACH;
      afloat.position.y = sea;
      dry.position.y = sea;
      fish.mesh.position.y = sea;
      water.update({
        dark: now.lamps,
        level: sea,
        glint: [
          now.sun[0] * GLITTER * now.day,
          now.sun[1] * GLITTER * now.day,
          now.sun[2] * GLITTER * now.day,
        ],
        seconds,
        shine,
        towardsSun: now.towardsSun,
      });
      critters.update({
        dark: now.lamps,
        day: now.day,
        light: [
          Math.min(1, now.sky[0] + now.sun[0] * 0.5),
          Math.min(1, now.sky[1] + now.sun[1] * 0.5),
          Math.min(1, now.sky[2] + now.sun[2] * 0.5),
        ],
        scale: canvas.height / (2 * Math.tan((camera.fov * Math.PI) / 360)),
        seconds,
        weather: view.weather,
      });
      clouds.update(
        {
          cameraHeight: camera.position.y,
          day: now.day,
          towardsSun: now.towardsSun,
          weather: view.weather,
        },
        elapsed
      );
      animals.update({
        dark: now.lamps,
        hour: view.hour,
        pikku: view.pikku,
        seconds,
      });
      fish.update(seconds, now.lamps, view.tide);
      wind.update(view.weather, seconds, elapsed, view.calm);
      life.update({ ...view, sea }, seconds);
      rain.update({
        distance: looking.distance,
        seconds,
        weather: view.weather,
      });
      last = {
        moment: {
          heat: view.weather === "hot" && !view.calm ? heatAt(view.hour) : 0,
          seconds,
          shafts: shaftsAt(view.hour, view.weather),
          sun: now.sun,
          towardsSun: now.towardsSun,
        },
        sea,
        shine,
      };
      draw(last.shine, last.moment, last.sea);
    },
    overhead: () => {
      pikku.group.localToWorld(seen.set(HEAD_AHEAD, HEAD_CLEAR, 0));

      return inPicture();
    },
    resize: () => {
      sizing.changed(clock());
    },
    rig,
    sharpen: (sharpness) => {
      if (sharpness !== sharpest) {
        sharpest = sharpness;
        sizing.press();
      }
    },
    ear: () => ({
      at: toMap(looking.target[0] ?? 0, looking.target[2] ?? 0),
      back: looking.distance,
    }),
    see: (point, lift = 0) => {
      const spot = toGround(point);
      seen.set(spot.x, ground.heightAt(spot.x, spot.z) + lift, spot.z);

      return inPicture();
    },
    time: () => {
      if (!last) {
        return 0;
      }

      for (let turn = 0; turn < WAKING; turn += 1) {
        draw(last.shine, last.moment, last.sea);
      }

      settle();
      const began = performance.now();

      for (let turn = 0; turn < TIMED; turn += 1) {
        draw(last.shine, last.moment, last.sea);
      }

      settle();

      return (performance.now() - began) / TIMED / MS_PER_SECOND;
    },
  };
};
