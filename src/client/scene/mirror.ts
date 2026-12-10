import {
  Matrix4,
  PerspectiveCamera,
  Plane,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import type { Scene, Texture, WebGLRenderer } from "three";

/**
 * What the sea shows of the world above it. The world is drawn a second
 * time, from as far under the water as the camera is over it, and the sea
 * lays that picture over itself. It is how a post, a boat or Bigfish comes to
 * stand in the water and not just in front of it.
 */

export interface Mirror {
  /** The picture of the world as the water sees it. */
  texture: Texture;
  /** Takes a point in the world to where it is in that picture. */
  matrix: Matrix4;
  /** Matches the picture to the size of the one it goes with, in pixels. */
  resize: (width: number, height: number) => void;
  /**
   * Draws the picture, for a camera that is above the water. `level` is
   * how high the sea stands, in metres.
   */
  draw: (
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    level: number
  ) => void;
  dispose: () => void;
}

/** The picture is this share of the size of the one it goes with. */
const SHARE = 0.5;

/** How many times each pixel's edge is sampled, to keep it smooth. */
const SAMPLES = 4;

const UP = new Vector3(0, 1, 0);

/**
 * Tilts the near edge of what a camera sees to lie along a plane, so that
 * nothing on the far side of the plane is drawn. The plane is given as the
 * camera sees it. This is Eric Lengyel's oblique near plane.
 */
const cutAt = (camera: PerspectiveCamera, plane: Plane): void => {
  const cut = new Vector4(
    plane.normal.x,
    plane.normal.y,
    plane.normal.z,
    plane.constant
  );

  const made = camera.projectionMatrix.elements;

  const corner = new Vector4(
    (Math.sign(cut.x) + (made[8] ?? 0)) / (made[0] ?? 1),
    (Math.sign(cut.y) + (made[9] ?? 0)) / (made[5] ?? 1),
    -1,
    (1 + (made[10] ?? 0)) / (made[14] ?? 1)
  );

  cut.multiplyScalar(2 / cut.dot(corner));
  made[2] = cut.x;
  made[6] = cut.y;
  made[10] = cut.z + 1;
  made[14] = cut.w;
};

export const createMirror = (): Mirror => {
  const target = new WebGLRenderTarget(1, 1, { samples: SAMPLES });
  const matrix = new Matrix4();
  const under = new PerspectiveCamera();
  const ahead = new Vector3();
  const surface = new Plane();

  return {
    dispose: () => {
      target.dispose();
    },
    draw: (renderer, scene, camera, level) => {
      // The camera's own reflection: as far under the water as it is over
      // it, looking up at what it looks down on, and upside down.
      const { x, y, z } = camera.position;
      camera.getWorldDirection(ahead);
      under.position.set(x, 2 * level - y, z);
      under.up.copy(UP).applyQuaternion(camera.quaternion);
      under.up.y = -under.up.y;
      under.lookAt(x + ahead.x, 2 * level - (y + ahead.y), z + ahead.z);
      under.updateMatrixWorld();
      under.projectionMatrix.copy(camera.projectionMatrix);

      matrix
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(under.projectionMatrix)
        .multiply(under.matrixWorldInverse);

      // Only what is above the water is in it.
      surface.set(UP, -level).applyMatrix4(under.matrixWorldInverse);
      cutAt(under, surface);

      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, under);
      renderer.setRenderTarget(before);
    },
    matrix,
    resize: (width, height) => {
      target.setSize(
        Math.max(1, Math.round(width * SHARE)),
        Math.max(1, Math.round(height * SHARE))
      );
    },
    texture: target.texture,
  };
};
