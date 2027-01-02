/** Help: how things work, what to do when they don't, and reporting a problem. In the editor and on Home alike. */
import "@inspa/kit/sheets.css";
import "./help.css";
import { docsUrl } from "@inspa/protocol";
import { useEffect, useId, useState } from "react";
import { keyText } from "../keyText.js";
import { openOutside } from "../openOutside.js";
import { CloseIcon, Dialog } from "../settings/Dialog.js";
import type { SetupApi } from "../settings/setupApi.js";
import { aboutLines, reportText, reportUrl, takesReports, withoutHome, type Report } from "./report.js";
import { TOPICS } from "./topics.js";

export interface HelpDialogProps {
  api: SetupApi;
  onClose: () => void;
  /** Opens on the report instead. */
  report?: boolean;
  /** What the project is built with, for the report. */
  stack?: string | null;
  /** What an app that stopped printed: goes with the report unless the person takes it out. */
  printed?: string;
  onShortcuts?: () => void;
  /** In the editor only: brings the first-run hints back. */
  onShowHints?: () => void;
}

export function HelpDialog({ report = false, ...props }: HelpDialogProps) {
  const [reporting, setReporting] = useState(report);
  return reporting ? (
    <ReportDialog {...props} onBack={report ? undefined : () => setReporting(false)} />
  ) : (
    <Topics {...props} onReport={() => setReporting(true)} />
  );
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="st-line">
      <h2 className="grow">{title}</h2>
      <button type="button" className="st-ib" aria-label="Close" title="Close" onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** A page of the docs, opened in the person's browser. The desktop window has no tabs, so it hands the address on. */
function DocsLink({ href, className, children, label }: { href: string; className?: string; children: string; label?: string }) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      onClick={(e) => {
        if (!("__TAURI__" in window)) return;
        e.preventDefault();
        openOutside(href);
      }}
    >
      {children}
    </a>
  );
}

function Topics({ onClose, onShortcuts, onShowHints, onReport }: HelpDialogProps & { onReport: () => void }) {
  return (
    <Dialog key="help" label="Help" top={92} width={640} onClose={onClose} testId="help">
      <Head title="Help" onClose={onClose} />
      <div className="st-groups hp-body">
        {TOPICS.map((g) => (
          <section key={g.title}>
            <h3 className="st-h3">{g.title}</h3>
            {g.topics.map((t) => (
              <details key={t.q} className="hp-topic" name="help">
                <summary>{t.q}</summary>
                <p className="st-muted">
                  {keyText(t.a)}{" "}
                  <DocsLink className="hp-more" href={docsUrl(t.page, t.section)} label={`Read more: ${t.q}`}>
                    Read more
                  </DocsLink>
                </p>
              </details>
            ))}
          </section>
        ))}
        <p className="hp-all">
          <DocsLink className="hp-more" href={docsUrl()}>
            All docs
          </DocsLink>
        </p>
      </div>
      <div className="st-line">
        {onShortcuts ? (
          <button type="button" className="st-btn" onClick={onShortcuts}>
            Keyboard shortcuts
          </button>
        ) : null}
        {onShowHints ? (
          <button type="button" className="st-btn" data-testid="help-hints" onClick={onShowHints}>
            Show the hints again
          </button>
        ) : null}
        <span className="grow" />
        <button type="button" className="st-btn" data-testid="help-report" onClick={onReport}>
          Report a problem
        </button>
      </div>
    </Dialog>
  );
}

function ReportDialog({ api, onClose, onBack, stack, printed }: HelpDialogProps & { onBack: (() => void) | undefined }) {
  const [message, setMessage] = useState("");
  const [about, setAbout] = useState<string | null>(null);
  const [withAbout, setWithAbout] = useState(true);
  const [withPrinted, setWithPrinted] = useState(true);
  const [state, setState] = useState<"writing" | "sending" | "open" | "blocked" | "closed">("writing");
  const [copied, setCopied] = useState<string | null>(null);
  const field = useId();
  useEffect(() => {
    const app = "__TAURI__" in window ? "desktop app" : "in a browser";
    api.about().then(
      (a) => setAbout(aboutLines(a, app, stack)),
      () => setAbout(aboutLines({ version: "", system: "" }, app, stack)),
    );
  }, [api, stack]);

  const report: Report = { message, about: withAbout ? about : null, printed: withPrinted && printed ? withoutHome(printed) : null };
  const empty = !message.trim();
  const send = async () => {
    setState("sending");
    if (!(await takesReports())) return setState("closed");
    setState(openOutside(reportUrl(report)) ? "open" : "blocked");
  };
  const copy = () =>
    navigator.clipboard.writeText(reportText(report)).then(
      () => setCopied("Copied."),
      () => setCopied("Couldn't copy. Select the text above and copy it yourself."),
    );
  const edited = () => {
    setState("writing");
    setCopied(null);
  };
  return (
    <Dialog key="report" label="Report a problem" top={92} width={560} onClose={onClose} testId="report">
      <Head title="Report a problem" onClose={onClose} />
      <div className="hp-body hp-form">
        <label className="st-lab" htmlFor={field}>
          What went wrong?
        </label>
        <textarea
          id={field}
          className="st-in hp-message"
          autoFocus
          rows={4}
          maxLength={3000}
          value={message}
          placeholder="What did you do, and what happened?"
          data-testid="report-message"
          onChange={(e) => {
            setMessage(e.target.value);
            edited();
          }}
        />
        <label className="hp-check">
          <input
            type="checkbox"
            checked={withAbout}
            onChange={(e) => {
              setWithAbout(e.target.checked);
              edited();
            }}
          />
          Include Inspa&apos;s version and this computer&apos;s system
        </label>
        {printed ? (
          <label className="hp-check">
            <input
              type="checkbox"
              checked={withPrinted}
              onChange={(e) => {
                setWithPrinted(e.target.checked);
                edited();
              }}
            />
            Include your app's log (check it for anything private)
          </label>
        ) : null}
        <div>
          <p className="st-lab">Your report</p>
          <pre className="st-code hp-sent" tabIndex={0} aria-label="Your report" data-testid="report-text">
            {reportText({ ...report, message: empty ? "(Your description)" : message })}
          </pre>
        </div>
        <p className="st-muted st-small">Continue on GitHub opens the report there, ready to post. You need a GitHub account, and the post will be public.</p>
      </div>
      {state === "closed" ? (
        <p className="st-bad" role="alert">
          GitHub isn&apos;t accepting reports right now. Copy yours and send it to whoever gave you Inspa.
        </p>
      ) : (
        <p className="st-muted st-small" role="status">
          {copied ?? (state === "open" ? "Opened in your browser. Post it from there." : null)}
          {state === "blocked" ? (
            <>
              Your browser blocked the page.{" "}
              <a href={reportUrl(report)} target="_blank" rel="noreferrer">
                Open it here
              </a>
            </>
          ) : null}
        </p>
      )}
      <div className="st-line">
        {onBack ? (
          <button type="button" className="st-btn" onClick={onBack}>
            Back
          </button>
        ) : null}
        <span className="grow" />
        <button type="button" className="st-btn" disabled={empty} data-testid="report-copy" onClick={() => void copy()}>
          Copy
        </button>
        <button type="button" className="st-btn st-btn--primary" disabled={empty || state === "sending"} data-testid="report-send" onClick={() => void send()}>
          Continue on GitHub
        </button>
      </div>
    </Dialog>
  );
}
