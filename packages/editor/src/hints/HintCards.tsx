/** The two hints as they are drawn (./hints.ts says which one is up), and what says each one's thing was done. */
import "./hints.css";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useHandSet } from "../inspector/handSet.js";
import { CloseIcon } from "../settings/Dialog.js";
import { useView } from "../stores.js";
import { toolOf } from "../view.js";
import { hintDone, useHint, type Hint } from "./hints.js";

/** Done once `count` goes up: what was there before the hint was asked for again doesn't count. */
function useDoneWhenMore(hint: Hint, count: number): void {
  const was = useRef(count);
  useEffect(() => {
    if (count > was.current) hintDone(hint);
    was.current = count;
  }, [hint, count]);
}

function Card({ hint, words, focusAfter }: { hint: Hint; words: string; focusAfter: string }) {
  // Closing by keyboard leaves the keyboard on what the hint was about.
  const close = () => {
    hintDone(hint);
    document.querySelector<HTMLElement>(focusAfter)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  return (
    <div
      className={`ed-hint${hint === "chat" ? " ed-hint--chat" : ""}`}
      role="note"
      aria-label="Hint"
      data-testid={`editor-hint-${hint}`}
      onKeyDown={onKeyDown}
    >
      <p>{words}</p>
      <button type="button" aria-label="Close this hint" title="Close" onClick={close}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** Beside Edit, until the first change by hand. */
export function EditHint() {
  const { edits, waiting } = useHandSet();
  useDoneWhenMore("edit", edits.length + waiting.length);
  // Double-click changes words only with Edit in hand: until then the hint says to take it.
  const editing = useView((s) => toolOf(s) === "edit");
  const words = editing ? "Double-click any words on a page to change them" : "Choose Edit, then double-click any words on a page to change them";
  return useHint() === "edit" ? <Card hint="edit" words={words} focusAfter='[data-testid="composer-tool-edit"]' /> : null;
}

/** Above the message box, until the first message. `messages` counts what has been said. */
export function ChatHint({ messages }: { messages: number }) {
  useDoneWhenMore("chat", messages);
  return useHint() === "chat" ? (
    <Card hint="chat" words="To change more than words, say what you want here." focusAfter='[data-testid="composer"] textarea' />
  ) : null;
}
