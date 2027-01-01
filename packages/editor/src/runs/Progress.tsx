/**
 * What the agent is doing for a message, and everything it did so far: the live line, which opens a frame with its
 * thoughts, its notes, the files it looked at and each change in code. Open while it works, unless the person closed one;
 * folded to how long it took once it is done.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { langFor, parseHunks, tokenize } from "../history/diff.js";
import type { ChatMessage } from "./chats.js";
import { historyOf, type HistoryRow } from "./history.js";
import { Said } from "./Said.js";
import { workTime, type Work } from "./work.js";
import { Fold, WorkLine } from "./WorkLine.js";
import "./progress.css";

const OPEN_KEY = "inspa:chat-progress";
const wanted = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(OPEN_KEY) !== "0";
  } catch {
    return true;
  }
};
const want = (open: boolean) => {
  try {
    globalThis.localStorage?.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    // No storage: open again next time.
  }
};

const EYE = "M1.800 8S4 3.800 8 3.800 14.200 8 14.200 8 12 12.200 8 12.200 1.800 8 1.800 8zM8 9.600a1.600 1.600 0 1 0 0-3.200 1.600 1.600 0 0 0 0 3.200z";
const PENCIL = "M2.500 13.500l2.500-.600 8-8L11.100 3l-8 8z";
const PAGE = "M9.500 2.500H4a.8.8 0 0 0-.8.8v9.400a.8.8 0 0 0 .8.800h8a.8.8 0 0 0 .8-.800V5.800zM9.500 2.500v3.300h3.300M5.800 8.600h4.400M5.800 11h2.800";
const SPEECH = "M3.500 3h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2.500V11H3.500a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z";
const ICON: Record<HistoryRow["kind"], string> = {
  thought:
    "M5.800 11.500h4.400M6.500 13.800h3M8 2.200a4.300 4.300 0 0 0-2.600 7.700c.3.300.4.600.4 1.600h4.400c0-1 .1-1.300.4-1.600A4.300 4.300 0 0 0 8 2.200z",
  said: SPEECH,
  plan: "M6 4h7.500M6 8h7.500M6 12h7.500M2.800 4h.010M2.800 8h.010M2.800 12h.010",
  look: EYE,
  change: PENCIL,
  code: PENCIL,
  check: "M3 8.500l3.300 3.300L13 4.500",
  use: "M6 2v3.500M10 2v3.500M4 5.500h8v2a4 4 0 0 1-8 0zM8 11.500V14",
  read: PAGE,
  save: PAGE,
  add: PENCIL,
};

/** The lines one write changed. */
function Diff({ diff, file }: { diff: string; file: string }) {
  const lang = langFor(file);
  return parseHunks(diff).map((h, i) => (
    <div key={i} className="ed-pg-hunk">
      {h.lines.map((l, j) => (
        <div key={j} className="l" data-kind={l.kind}>
          <span className="sg" aria-hidden="true">
            {l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""}
          </span>
          <code>
            {tokenize(l.text, lang).map((t, k) => (
              <span key={k} data-k={t.kind}>
                {t.text}
              </span>
            ))}
          </code>
        </div>
      ))}
    </div>
  ));
}

/** A row that opens to what is behind it. */
function More({ head, children, ...rest }: { head: ReactNode; children: () => ReactNode; "data-testid"?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ed-pg-more" aria-expanded={open} onClick={() => setOpen(!open)} {...rest}>
        {head}
        <Fold />
      </button>
      {open && children()}
    </>
  );
}

/** What it thought or said; a long one folds, so the steps around it stay in view. */
function Words({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const said = text.replace(/\n\s*\n/g, "\n");
  const long = said.length > 360 || said.split("\n").length > 8;
  return (
    <>
      <p className={long && !open ? "ed-pg-cut" : undefined}>
        <Said text={said} />
      </p>
      {long && (
        <button type="button" className="ed-pg-all" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </>
  );
}

function Row({ row }: { row: HistoryRow }) {
  let body: ReactNode;
  if (!("raw" in row) && row.kind !== "code") {
    body = <Words text={row.text} />;
  } else if (row.kind === "code") {
    const head = (
      <>
        <span className="t">{row.text}</span>
        <span className="n">
          {row.added > 0 && <ins aria-label={`${row.added} lines added`}>+{row.added}</ins>}
          {row.removed > 0 && <del aria-label={`${row.removed} lines removed`}>−{row.removed}</del>}
        </span>
      </>
    );
    body = row.diffs.length ? (
      <More head={head} data-testid="chat-code">
        {() => (
          <div className="ed-pg-code" data-testid="chat-code-lines">
            <div className="f">{row.file}</div>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll area must be reachable from the keyboard */}
            <div className="b" tabIndex={0} role="region" aria-label={`What changed in ${row.file}`}>
              <div>
                {row.diffs.map((d, i) => (
                  <Diff key={i} diff={d} file={row.file} />
                ))}
              </div>
            </div>
            {row.truncated && <div className="f">Only the first lines are shown.</div>}
          </div>
        )}
      </More>
    ) : (
      <span className="ed-pg-plain">{head}</span>
    );
  } else {
    body = (
      <More head={<span className="t">{row.text}</span>}>
        {() => (
          <ul>
            {row.raw.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </More>
    );
  }
  return (
    <li className="ed-pg-row" data-kind={row.kind}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[row.kind]} />
      </svg>
      <div>{body}</div>
    </li>
  );
}

export function Progress({ message, working, work }: { message: ChatMessage | undefined; working: boolean; work: Work }) {
  const steps = message?.steps;
  const rows = useMemo(() => historyOf(steps ?? [], working), [steps, working]);
  const [open, setOpen] = useState(working && wanted());
  const list = useRef<HTMLOListElement>(null);
  /** At its end, the frame follows what is new; scrolled up, it stays where the person reads. */
  const follow = useRef(true);
  const [was, setWas] = useState(working);
  if (was !== working) {
    setWas(working);
    // Done: it folds, unless the person is reading in it.
    setOpen(working ? wanted() : open && !follow.current);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows each new row
  useLayoutEffect(() => {
    if (working && open && follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [rows, open, working]);

  if (!working && !rows.length) return null;
  const toggle = () => {
    follow.current = true;
    if (working) want(!open);
    setOpen(!open);
  };
  return (
    <div className="ed-pg" data-open={open && rows.length > 0}>
      {working ? (
        // Timed from its saved message: before that it may only have waited its turn.
        <WorkLine work={work} open={open} {...(message ? { since: Date.parse(message.startedAt) } : {})} {...(rows.length ? { onToggle: toggle } : {})} />
      ) : (
        <button type="button" className="ed-pg-did" data-testid="chat-did" aria-expanded={open} onClick={toggle}>
          {message?.durationMs ? `Worked for ${workTime(Math.max(1000, message.durationMs))}` : "What it did"}
          <Fold />
        </button>
      )}
      {open && rows.length > 0 && (
        <ol
          ref={list}
          className="ed-pg-frame"
          data-testid="chat-history"
          aria-label="What it did"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll area must be reachable from the keyboard
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
        >
          {rows.map((r, i) => (
            <Row key={i} row={r} />
          ))}
        </ol>
      )}
    </div>
  );
}
