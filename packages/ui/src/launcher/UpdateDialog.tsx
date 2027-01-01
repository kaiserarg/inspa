/** A newer Inspa: how far it is, and the button that installs it. Over Home and every tab alike. */
import { Dialog, Swirl } from "@inspa/editor/settings";
import { useEffect, useRef, useState } from "react";
import { askShell, RELEASES, useUpdate, type Update } from "./update.js";

const FAILED = { check: "Couldn't check for updates", download: "Couldn't download the update", install: "Couldn't install the update" };

function titleOf(u: Update | null): string {
  if (!u) return "This copy of Inspa can't update itself";
  if (u.state === "failed") return FAILED[u.step];
  if (u.state === "latest") return "Inspa is up to date";
  if (u.state === "downloading") return `Downloading Inspa ${u.version}`;
  if (u.state === "ready") return `Inspa ${u.version} is ready to install`;
  if (u.state === "installing") return `Installing Inspa ${u.version}`;
  return "Checking for updates";
}

export function UpdateDialog({
  working,
  onLeave,
  onClose,
}: {
  /** The tabs an agent is at work in, by name. */
  working: readonly string[];
  /** Resolves once every tab has written its last change and is closed. */
  onLeave: () => Promise<void>;
  onClose: () => void;
}) {
  const update = useUpdate();
  const [leaving, setLeaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const check = () => {
    setRefused(null);
    askShell("update_check").catch((e: unknown) => setRefused(String(e)));
  };
  // Opening it is asking.
  useEffect(() => {
    if (update && ["idle", "latest", "failed"].includes(update.state)) check();
  }, []);
  // A dialog that opens puts the keyboard on the first link in it.
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => main.current?.focus(), [update?.state]);
  const install = async () => {
    setLeaving(true);
    await onLeave();
    await askShell("update_install").catch((e: unknown) => setRefused(String(e)));
    setLeaving(false);
  };

  const state = update?.state;
  const busy = leaving || state === "installing";
  const failed = state === "failed" || refused !== null;
  const byHand = (
    <a className="st-btn" href={`${RELEASES}/latest`} target="_blank" rel="noreferrer">
      Download it yourself
    </a>
  );
  return (
    <Dialog label="Updates" top={120} width={440} testId="update" onClose={() => busy || onClose()}>
      <div className="st-line" role="status">
        {busy || state === "idle" || state === "checking" ? <Swirl className="up-swirl" /> : null}
        <h2 className="grow">{titleOf(update)}</h2>
      </div>
      {!update ? <p className="st-muted">Download the newest version and install it over this one. Your projects stay as they are.</p> : null}
      {state === "latest" ? <p className="st-muted">You have version {update!.current}.</p> : null}
      {update?.state === "downloading" ? (
        <>
          <div
            className="up-bar"
            role="progressbar"
            aria-label="Downloaded"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(update.percent === null ? {} : { "aria-valuenow": update.percent })}
          >
            <i style={{ width: `${update.percent ?? 0}%` }} />
          </div>
          <p className="st-muted">You can close this and keep working. An Update button appears at the top when it&apos;s ready.</p>
        </>
      ) : null}
      {update?.state === "ready" ? (
        <>
          <p className="st-muted">
            You have version {update.current}. Inspa closes, installs the update and opens again. Your projects stay as they are.{" "}
            <a className="up-notes" href={`${RELEASES}/tag/v${encodeURIComponent(update.version)}`} target="_blank" rel="noreferrer">
              See what&apos;s new
            </a>
          </p>
          {working.length && !leaving ? (
            <p data-testid="update-working">
              {working.length === 1 ? `An agent is still working in ${working[0]}.` : `Agents are still working in ${working.join(", ")}.`} Updating now stops{" "}
              {working.length === 1 ? "it" : "them"}.
            </p>
          ) : null}
        </>
      ) : null}
      {failed ? (
        <p className="st-bad" role="alert">
          {refused ?? (update?.state === "failed" ? update.error : null)}
        </p>
      ) : null}
      {busy ? null : (
        <div className="st-line">
          {failed || !update ? byHand : null}
          <span className="grow" />
          <button type="button" className="st-btn" onClick={onClose}>
            {state === "ready" ? "Later" : "Close"}
          </button>
          {state === "failed" ? (
            <button type="button" className="st-btn st-btn--primary" onClick={check}>
              Try again
            </button>
          ) : state === "ready" ? (
            <button type="button" className="st-btn st-btn--primary" ref={main} data-testid="update-install" onClick={() => void install()}>
              Restart and update
            </button>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
