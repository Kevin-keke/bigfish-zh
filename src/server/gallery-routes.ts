import { MADE_TYPE } from "../world/made.ts";
import type { PictureStore } from "./gift-routes.ts";
import { servePicture } from "./gift-routes.ts";

/**
 * The requests a browser makes about what Bigfish has made: the picture of one
 * thing. They only ever read.
 */

/** The part of Bigfish's world these requests use. */
export interface GalleryWorld {
  madePicture: (id: number) => Promise<string | null>;
}

const MADE_PATH = /^\/api\/gallery\/(?<id>[1-9]\d{0,8})\.png$/u;

/** The made thing a path asks for the picture of, if it is such a path. */
export const madeIdOf = (path: string): number | null => {
  const id = MADE_PATH.exec(path)?.groups?.id;

  return id === undefined ? null : Number(id);
};

/** The picture of something Bigfish made, once Bigfish has been told of it. */
export const showMade = async (
  id: number,
  world: GalleryWorld,
  pictures: PictureStore
): Promise<Response> =>
  await servePicture(pictures, await world.madePicture(id), MADE_TYPE);
