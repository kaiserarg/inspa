/** The one line that says what an agent is doing now, in the open chat, the rows of other chats and the list of chats. */
import { useEffect, useRef, useState } from "react";
import { Swirl } from "../icons.js";
import { workTime, workWords, type Work } from "./work.js";
import "./work.css";

/**
 * The words, which change once a second at most however fast the steps come. Decoration for a screen reader: whoever
 * draws them says the step itself.
 */
function WorkWords({ work, since }: { work: Work; since?: number }) {
  const newest = useRef(work);
  newest.current = work;
  const [s, set] = useState(() => ({ work, from: Date.now(), now: Date.now() }));
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const next = newest.current;
      set((was) => (was.work.text === next.text ? { ...was, now } : { work: next, from: now, now }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  // Stop answers at once.
  const words = work.kind === "still" ? work.text : workWords(s.work, (s.now - s.from) / 1000);
  return (
    <span className="ed-work-l" aria-hidden="true">
      <span key={words} className="ed-work-w" data-testid="work-words">
        {words}
      </span>
      {since !== undefined && <time>{workTime(s.now - since)}</time>}
    </span>
  );
}

/** The words in a row of another chat, where a screen reader reads the step as part of the row. */
export function Doing({ work }: { work: Work }) {
  return (
    <span className="ed-work-row">
      <span className="ed-work-said">{work.text}</span>
      <WorkWords work={work} />
    </span>
  );
}

/** The line in the open chat, with the swirl in front and how long it has worked at the end. With `onToggle` it opens and closes what is under it. */
export function WorkLine({ work, since, open = false, onToggle }: { work: Work; since?: number; open?: boolean; onToggle?: (() => void) | undefined }) {
  const line = (
    <>
      <Swirl />
      <WorkWords work={work} {...(since === undefined ? {} : { since })} />
    </>
  );
  return (
    <div data-testid="chat-work" className="ed-work-line">
      <span className="ed-work-said" role="status">
        {work.text}
      </span>
      {onToggle ? (
        <button type="button" className="ed-work" data-testid="chat-progress" aria-expanded={open} aria-label="Progress" onClick={onToggle}>
          {line}
          <Fold />
        </button>
      ) : (
        <div className="ed-work">{line}</div>
      )}
    </div>
  );
}

/** The chevron of a row that opens: right when closed, down when open. */
export function Fold() {
  return (
    <svg
      className="ed-fold"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.500 10.500 8 6 12.500" />
    </svg>
  );
}
