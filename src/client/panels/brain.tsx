import type {
  BrainPage,
  CuriousView,
  NoteView,
  SettledView,
  WonderView,
} from "../../world/pages.ts";
import { usePage } from "../live/use-page.ts";
import { Note } from "../shell.tsx";
import { Heading, Intro, SMALL } from "./page.tsx";

interface AddedProps {
  id: string;
  title: string;
  /** What to say while there is nothing. */
  none: string;
  notes: readonly NoteView[];
}

const Added = ({ id, title, none, notes }: AddedProps) => (
  <section aria-labelledby={id} className="flex flex-col gap-1.5">
    <Heading id={id}>{title}</Heading>
    {notes.length === 0 ? (
      <p className={`${SMALL} text-ink/85`}>{none}</p>
    ) : (
      <ul className="flex flex-col gap-2">
        {notes.map((note) => (
          <li
            className={`${SMALL} text-ink`}
            key={`${note.madeOn}:${note.text}`}
          >
            {note.text}
          </li>
        ))}
      </ul>
    )}
  </section>
);

interface CuriousProps {
  curious: readonly CuriousView[];
}

/** The subjects of a list, as a run of words. */
const listed = (curious: readonly CuriousView[]): string =>
  curious.map((interest) => interest.subject).join(", ");

const Curious = ({ curious }: CuriousProps) => {
  const lasting = curious.filter((interest) => interest.lasting);
  const lately = curious.filter((interest) => !interest.lasting);

  return (
    <section aria-labelledby="curious" className="flex flex-col gap-1.5">
      <Heading id="curious">Bigfish 好奇的事</Heading>
      {curious.length === 0 ? (
        <p className={`${SMALL} text-ink/85`}>
          还没有什么引起 Bigfish 的兴趣。
        </p>
      ) : null}
      {lasting.length > 0 ? (
        <p className={`${SMALL} text-ink`}>
          <span className="text-ink/70">念念不忘：</span>
          {listed(lasting)}
        </p>
      ) : null}
      {lately.length > 0 ? (
        <p className={`${SMALL} text-ink`}>
          <span className="text-ink/70">最近：</span>
          {listed(lately)}
        </p>
      ) : null}
    </section>
  );
};

/** How far along a question is, in a word or two. */
const STAGES: Readonly<Record<WonderView["stage"], string>> = {
  carried: "念念不忘",
  leaning: "有所倾向",
  passing: "问过一次",
};

interface WondersProps {
  wonders: readonly WonderView[];
}

const Wonders = ({ wonders }: WondersProps) => (
  <section aria-labelledby="wonders" className="flex flex-col gap-1.5">
    <Heading id="wonders">Bigfish 感到困惑的事</Heading>
    {wonders.length === 0 ? (
      <p className={`${SMALL} text-ink/85`}>Bigfish 还没有对什么感到困惑。</p>
    ) : (
      <ul className="flex flex-col gap-2">
        {wonders.map((wonder) => (
          <li
            className={`${SMALL} text-ink flex flex-col`}
            key={`${wonder.askedOn}:${wonder.text}`}
          >
            <span>{wonder.text}</span>
            <span className="text-ink/70">
              {STAGES[wonder.stage]}
              {wonder.view === null ? null : `: ${wonder.view}`}
            </span>
          </li>
        ))}
      </ul>
    )}
  </section>
);

interface ViewsProps {
  views: readonly SettledView[];
}

const Views = ({ views }: ViewsProps) => (
  <section aria-labelledby="views" className="flex flex-col gap-1.5">
    <Heading id="views">Bigfish 逐渐形成的看法</Heading>
    {views.length === 0 ? (
      <p className={`${SMALL} text-ink/85`}>
        还没有什么沉淀下来。一个看法得先经得起一些日子。
      </p>
    ) : (
      <ul className="flex flex-col gap-2">
        {views.map((view) => (
          <li
            className={`${SMALL} text-ink flex flex-col`}
            key={`${view.heldSince}:${view.text}`}
          >
            <span>{view.text}</span>
            <span className="text-ink/70">最初是：{view.about}</span>
          </li>
        ))}
      </ul>
    )}
  </section>
);

interface MindProps {
  page: BrainPage;
}

const Mind = ({ page }: MindProps) => (
  <div className="flex flex-col gap-5">
    <Added
      id="traits"
      none="Bigfish 还没有改变。它一点一点地慢慢发生。"
      notes={page.traits}
      title="Bigfish 变成了什么"
    />
    <Added
      id="skills"
      none="Bigfish 还没有琢磨出什么。"
      notes={page.skills}
      title="Bigfish 琢磨出了什么"
    />
    <Curious curious={page.curious} />
    <Wonders wonders={page.wonders} />
    <Views views={page.views} />
  </div>
);

/**
 * Who Bigfish is, as far as Bigfish has made it so: what Bigfish has added to the
 * persona it began with. The persona itself is not shown here.
 */
export const Brain = () => {
  const loaded = usePage<BrainPage>("/api/brain");

  return (
    <>
      <Intro stamp={null}>
        这些都不是别人替 Bigfish 写的。Bigfish
        一点点地，从每一天的样子里，把它们添到它最初的样子上。
      </Intro>
      {loaded.status === "loading" ? <Note>思考中&hellip;</Note> : null}
      {loaded.status === "failed" || loaded.status === "missing" ? (
        <Note>无法联系上 Bigfish。请稍后再试。</Note>
      ) : null}
      {loaded.status === "ready" ? <Mind page={loaded.data} /> : null}
    </>
  );
};
