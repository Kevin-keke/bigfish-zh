import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import type { GiftKind } from "../../world/gifts.ts";
import {
  NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  NO_NAME,
  TOKEN_FIELD,
} from "../../world/gifts.ts";
import type { GiftAnswer, GiftRefusal, OwnGift } from "../../world/pages.ts";
import { PersonCheck } from "./person-check.tsx";
import { shrinkPicture } from "./shrink.ts";
import { REFUSALS, describeArrival, describeRoom } from "./words.ts";

/** How leaving something has gone so far. */
type Sent =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "left"; gift: OwnGift }
  | { status: "refused"; why: GiftRefusal }
  | { status: "failed" };

/** A picture that is ready to send, with an address to show it by. */
interface Chosen {
  blob: Blob;
  preview: string;
}

/** Sends the form. Null if no answer came back that could be read. */
const send = async (data: FormData): Promise<GiftAnswer | null> => {
  try {
    const response = await fetch("/api/gifts", { body: data, method: "POST" });

    // SAFETY: this is our own server's answer. What the world answers is
    // built as a `GiftAnswer`, from `src/world/pages.ts`, whatever its
    // status. The Worker's own refusal of one request too many is plain
    // text, which fails to parse and is caught below.
    return (await response.json()) as GiftAnswer;
  } catch {
    return null;
  }
};

const said = (sent: Sent): string | null => {
  switch (sent.status) {
    case "left": {
      return describeArrival(sent.gift);
    }

    case "refused": {
      return REFUSALS[sent.why];
    }

    case "failed": {
      return "无法联系上小岛。请稍后再试。";
    }

    default: {
      return null;
    }
  }
};

const LABEL = "text-base/7 font-medium text-ink sm:text-sm/6";
const HINT = "text-base/7 text-pretty text-ink/70 sm:text-sm/6";

const FIELD =
  "block w-full rounded-lg bg-white/65 px-3 py-1.5 text-base/7 text-ink outline -outline-offset-1 outline-ink/25 placeholder:text-ink/45 focus:outline-2 focus:-outline-offset-1 focus:outline-ink sm:text-sm/6";

interface ChoiceProps {
  value: GiftKind;
  label: string;
  chosen: GiftKind;
  onChoose: (kind: GiftKind) => void;
}

const Choice = ({ value, label, chosen, onChoose }: ChoiceProps) => {
  const id = useId();

  return (
    <div className="text-ink flex gap-2 text-base/7 sm:text-sm/6">
      <span className="flex h-lh items-center">
        <span className="group inline-grid size-5 grid-cols-1 sm:size-4">
          <input
            checked={chosen === value}
            className="border-ink/35 checked:border-ink checked:bg-ink focus-visible:outline-ink disabled:border-ink/20 disabled:bg-ink/8 disabled:checked:bg-ink/8 col-start-1 row-start-1 appearance-none rounded-full border bg-white/65 focus-visible:outline-2 focus-visible:outline-offset-2 forced-colors:appearance-auto"
            id={id}
            name="kind"
            onChange={() => {
              onChoose(value);
            }}
            type="radio"
            value={value}
          />
          <span className="bg-paper-bright group-has-disabled:bg-ink/40 pointer-events-none col-start-1 row-start-1 size-[round(down,40%,1px)] self-center justify-self-center rounded-full group-not-has-checked:opacity-0" />
        </span>
      </span>
      <label htmlFor={id}>{label}</label>
    </div>
  );
};

interface LeaveFormProps {
  /** The public key of the check that a visitor is a person. */
  siteKey: string;
  /** Called once something has been left, with what it was. */
  onLeft: (gift: OwnGift) => void;
}

/** The form a visitor leaves a note or a picture with. */
export const LeaveForm = ({ siteKey, onLeft }: LeaveFormProps) => {
  const [kind, setKind] = useState<GiftKind>("note");
  const [note, setNote] = useState("");
  const [picture, setPicture] = useState<Chosen | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [sent, setSent] = useState<Sent>({ status: "idle" });
  const nameId = useId();
  const noteId = useId();
  const pictureId = useId();
  // How many pictures have been chosen, to tell the latest from one before.
  const choices = useRef(0);

  const filled = kind === "note" ? note.trim() !== "" : picture !== null;
  const ready = filled && token !== null && sent.status !== "sending";
  const message = said(sent);

  // The address a picture is shown by is the browser's to keep until it is
  // given back. It is given back when another picture takes its place, and
  // when the form is put away with one still chosen.
  useEffect(() => {
    const preview = picture?.preview;

    return () => {
      if (preview !== undefined) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [picture]);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = event.target.files ?? [];
    choices.current += 1;
    const choice = choices.current;
    setPicture(null);
    setUnreadable(false);

    if (!file) {
      return;
    }

    const blob = await shrinkPicture(file);

    // Another picture was chosen while this one was being redrawn. A big
    // one takes longer than a small one, so it is not the last to be done
    // that is sent, but the last to be chosen.
    if (choice !== choices.current) {
      return;
    }

    setUnreadable(blob === null);

    if (blob !== null) {
      setPicture({ blob, preview: URL.createObjectURL(blob) });
    }
  };

  const leave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // The picture is sent as it was redrawn, never as it was chosen.
    data.delete("picture");

    if (kind === "picture" && picture !== null) {
      data.set("picture", picture.blob, "picture.jpg");
    }

    data.set(TOKEN_FIELD, token ?? "");
    setSent({ status: "sending" });
    const answer = await send(data);
    // Proof of a person can be used once, so the check is made afresh.
    setToken(null);
    setRound((was) => was + 1);

    if (answer === null) {
      setSent({ status: "failed" });

      return;
    }

    if (!answer.ok) {
      setSent({ status: "refused", why: answer.why });

      return;
    }

    setSent({ gift: answer.gift, status: "left" });
    setNote("");
    setPicture(null);
    onLeft(answer.gift);
  };

  return (
    <form className="flex flex-col gap-6" onSubmit={leave}>
      <fieldset>
        <legend className={LABEL}>你想留点什么？</legend>
        <div className="flex gap-6 pt-2">
          <Choice
            chosen={kind}
            label="一张纸条"
            onChoose={setKind}
            value="note"
          />
          <Choice
            chosen={kind}
            label="一张图片"
            onChoose={setKind}
            value="picture"
          />
        </div>
      </fieldset>
      <div className="flex flex-col gap-2">
        <label className={LABEL} htmlFor={nameId}>
          你的名字
        </label>
        <input
          autoComplete="off"
          className={FIELD}
          id={nameId}
          maxLength={NAME_MAX_LENGTH}
          name="name"
          placeholder={NO_NAME}
          type="text"
        />
        <p className={HINT}>
          会显示在 Bigfish 留下的每样东西旁边。留空就是「
          {NO_NAME}」。
        </p>
      </div>
      {kind === "note" ? (
        <div className="flex flex-col gap-2">
          <label className={LABEL} htmlFor={noteId}>
            你的纸条
          </label>
          <textarea
            className={FIELD}
            id={noteId}
            maxLength={NOTE_MAX_LENGTH}
            name="note"
            onChange={(event) => {
              setNote(event.target.value);
            }}
            rows={3}
            value={note}
          />
          <p className={`${HINT} tabular-nums`}>
            {describeRoom(NOTE_MAX_LENGTH - note.length)}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className={LABEL} htmlFor={pictureId}>
            你的图片
          </label>
          <input
            accept="image/*"
            className="text-ink/80 file:bg-ink/8 file:text-ink hover:file:bg-ink/12 block w-full text-base/7 file:mr-3 file:rounded-md file:px-2.5 file:py-1 file:text-sm/6 file:font-medium sm:text-sm/6"
            id={pictureId}
            key={round}
            name="picture"
            onChange={choose}
            type="file"
          />
          {picture === null ? null : (
            <img
              alt="你选中的图，将按此发送。"
              className="outline-ink/15 max-h-48 w-fit rounded-[min(1vw,12px)] outline-1 -outline-offset-1"
              src={picture.preview}
            />
          )}
          <p className={HINT}>
            {unreadable
              ? "那张图片读不出来。换一张试试。"
              : "发送前会先缩小，拍摄的地点和时间信息也会被去掉。"}
          </p>
        </div>
      )}
      <PersonCheck key={round} onToken={setToken} siteKey={siteKey} />
      <p className={HINT}>
        纸条和图片会先发送给 OpenAI 检查，然后 Bigfish 才能看到。Bigfish
        放走的图片会被删除。本站只保留一个
        cookie，用来统计你今天留下了几件东西。
      </p>
      <div className="flex">
        <button
          className="bg-ink text-paper-bright hover:bg-ink/85 focus-visible:outline-ink disabled:bg-ink/40 rounded-lg px-3 py-1.5 text-base/7 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 sm:text-sm/6"
          disabled={!ready}
          type="submit"
        >
          {sent.status === "sending" ? "正在留下…" : "留在岛上"}
        </button>
      </div>
      <output className="text-ink block text-base/7 text-pretty empty:hidden sm:text-sm/6">
        {message}
      </output>
    </form>
  );
};
