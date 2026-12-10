import type { GalleryPage, MadeThing } from "../../world/pages.ts";
import { countMade, describeMade } from "../gallery/words.ts";
import { usePage } from "../live/use-page.ts";
import { Note } from "../shell.tsx";
import { Intro, LINE, SMALL, Stamp } from "./page.tsx";
import workbench from "./stamps/workbench.webp?url";

const REFRESH_MS = 60_000;

/** The four photo corners that hold a picture to the page. */
const Corners = () => (
  <>
    <i aria-hidden="true" className="photo-corner top-0 left-0" />
    <i aria-hidden="true" className="photo-corner top-0 right-0 rotate-90" />
    <i aria-hidden="true" className="photo-corner bottom-0 left-0 -rotate-90" />
    <i
      aria-hidden="true"
      className="photo-corner right-0 bottom-0 rotate-180"
    />
  </>
);

interface ThingProps {
  thing: MadeThing;
}

const Thing = ({ thing }: ThingProps) => (
  <li className="flex flex-col gap-3">
    <div className="relative p-1.5">
      <img
        alt=""
        className="bg-ink/8 h-auto w-full"
        height={thing.height}
        loading="lazy"
        src={`/api/gallery/${thing.id}.png`}
        width={thing.width}
      />
      <Corners />
    </div>
    <div className="flex flex-col gap-1">
      <h3 className="font-hand text-forest text-lg/[1.2] font-bold text-balance">
        {thing.title}
      </h3>
      <p className={`${LINE} text-ink`}>{thing.shows}</p>
      <p className={`${SMALL} text-ink/70 tabular-nums`}>
        {describeMade(thing)}
      </p>
    </div>
  </li>
);

interface MadeProps {
  page: GalleryPage;
}

const Made = ({ page }: MadeProps) =>
  page.things.length === 0 ? (
    <div className="flex flex-col gap-4 pt-1.5">
      <div className="relative mx-0.75 grid min-h-65 place-items-center px-4 pt-7.5 pb-4.5">
        <Stamp className="h-41 w-43.5" src={workbench} />
        <Corners />
      </div>
      <output className={`${LINE} text-ink/85 block text-center font-semibold`}>
        Bigfish 还没有做出任何东西。
      </output>
    </div>
  ) : (
    <div className="flex flex-col gap-5">
      <p className={`${SMALL} text-forest font-semibold tabular-nums`}>
        {countMade(page.total, page.things.length)}
      </p>
      <ul className="grid gap-y-10">
        {page.things.map((thing) => (
          <Thing key={thing.id} thing={thing} />
        ))}
      </ul>
    </div>
  );

/** Everything Bigfish has made at the workbench, newest first. */
export const Gallery = () => {
  const loaded = usePage<GalleryPage>("/api/gallery", REFRESH_MS);

  return (
    <>
      <Intro stamp={null}>
        有时 Bigfish 会在棚屋的工作台上，用随手可得的材料做点东西。Bigfish
        决定做什么，再由一个模型根据它的话画出图来。
      </Intro>
      {loaded.status === "loading" ? <Note>正在查看&hellip;</Note> : null}
      {loaded.status === "failed" || loaded.status === "missing" ? (
        <Note>无法联系上小岛。请稍后再试。</Note>
      ) : null}
      {loaded.status === "ready" ? <Made page={loaded.data} /> : null}
    </>
  );
};
