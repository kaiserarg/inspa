/**
 * The bar over the tools once something is changed by hand (./handSet.ts): the list of changes, undo for each or all, the
 * whole set to the chat, or keep it, which puts the bar away.
 */
import { useEffect, useRef, useState } from "react";
import { attachToComposer, useComposerListening } from "../composer/attach.js";
import { useCommands, useSession } from "../stores.js";
import { can } from "../people/roles.js";
import { useRole } from "../people/useRole.js";
import { toast } from "../surfaces/toasts.js";
import { tip } from "../surfaces/tips.js";
import { type HandEdit, undoAllSteps } from "./edits.js";
import { dropWaiting, handSet, keepEdits, reviewWords, useHandBar, useHandSet } from "./handSet.js";

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const needChat = (n: number) => (n === 1 ? "1 needs the chat" : `${n} need the chat`);

export function YourEdits() {
  const shown = useHandBar();
  return can(useRole(), "edit") && shown ? <Bar /> : null;
}

function Bar() {
  const steps = useSession((s) => s.steps);
  const saving = useSession((s) => s.saving === "code");
  const cur = useSession((s) => s.cur);
  const { revertSteps } = useCommands();
  const { since, groups, edits, waiting } = useHandSet();
  const written = edits.filter((e) => !e.waiting);
  const chat = useComposerListening();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        toggle.current?.focus();
      } else if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", close, true);
    document.addEventListener("pointerdown", close, true);
    return () => {
      document.removeEventListener("keydown", close, true);
      document.removeEventListener("pointerdown", close, true);
    };
  }, [open]);
  const undo = async (picked: readonly HandEdit[]) => {
    dropWaiting(picked.flatMap((e) => e.waiting ?? []));
    const ns = picked.flatMap((e) => e.steps);
    if (!ns.length || !revertSteps || busy) return;
    setBusy(true);
    try {
      const live = written.flatMap((e) => e.steps);
      // The last edit left: put the file back as it was found. When a chat changed the same lines since, only the edit.
      if (ns.length === live.length) await revertSteps(undoAllSteps(steps, cur, live, since), { quiet: true }).catch(() => revertSteps(ns, { quiet: true }));
      else await revertSteps(ns, { quiet: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't undo it");
    } finally {
      setBusy(false);
    }
  };
  const review = () => {
    if (attachToComposer(reviewWords(written.length, waiting.length))) handSet.setState({ inChat: true });
  };
  return (
    <div ref={root} className="ed-edits" role="region" aria-label="Your edits" data-testid="editor-your-edits">
      <div className="ed-edits-bar">
        <button
          ref={toggle}
          type="button"
          className="n"
          aria-expanded={open}
          {...tip("See each change")}
          data-testid="editor-your-edits-count"
          onClick={() => setOpen(!open)}
        >
          {edits.length} {edits.length === 1 ? "change" : "changes"}
          <Icon d="M4.5 6.5L8 10l3.5-3.5" />
        </button>
        <span className={waiting.length && !saving ? "wait" : "none"} role="status" data-testid="editor-your-edits-status">
          {saving ? "Saving…" : waiting.length ? needChat(edits.length - written.length) : "Saved"}
        </span>
        <span className="d" aria-hidden="true" />
        {(revertSteps || !written.length) && (
          <button type="button" disabled={busy || saving} data-testid="editor-your-edits-undo-all" onClick={() => void undo(edits)}>
            Undo all
          </button>
        )}
        {chat && (
          <button
            type="button"
            {...tip("Add these changes to a message to your AI")}
            disabled={busy || saving}
            data-testid="editor-your-edits-review"
            onClick={review}
          >
            Review in chat
          </button>
        )}
        {written.length > 0 && (
          <button
            type="button"
            className="keep"
            {...tip("Keep these changes and clear the list. They stay in History")}
            disabled={busy || saving}
            data-testid="editor-your-edits-keep"
            onClick={keepEdits}
          >
            Keep
          </button>
        )}
      </div>
      {open && (
        <div className="ed-edits-list" data-testid="editor-your-edits-list">
          {groups.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <div className="g">{g.title}</div>
              {g.edits.map((e) => (
                <div key={e.waiting ? `w${e.waiting[0]}` : e.steps[0]} className="r" data-testid="editor-your-edit">
                  <span className="l" title={e.label}>
                    {e.label}
                  </span>
                  {e.after !== null && (
                    <span className="v" title={`${e.before ?? "none"} to ${e.after}`}>
                      {e.before !== null && `${e.before} to `}
                      <b>{e.after}</b>
                    </span>
                  )}
                  {e.waiting && <span className="wait">Needs the chat</span>}
                  {(revertSteps || e.waiting) && (
                    <button type="button" aria-label={`Undo ${e.label}`} title={`Undo ${e.label}`} disabled={busy || saving} onClick={() => void undo([e])}>
                      <Icon d="M6 3L2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
