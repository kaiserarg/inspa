/** How the agent works on this project: which engine it uses, and making one of your own. */
import { useEffect, useState } from "react";
import { useCommands } from "../stores.js";
import type { Engines, ExtrasApi } from "./extrasApi.js";

export function EnginePicker({ api }: { api: ExtrasApi }) {
  const canEdit = !!useCommands().libraryEdits;
  const [known, setKnown] = useState<Engines | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const fail = (e: unknown) => setFailed(e instanceof Error ? e.message : String(e));
  useEffect(() => void api.engines().then(setKnown, fail), [api]);
  const change = (what: Promise<Engines>, then?: (now: Engines) => void) => {
    setBusy(true);
    setFailed(null);
    setMade(null);
    what
      .then((now) => {
        setKnown(now);
        then?.(now);
      }, fail)
      .finally(() => setBusy(false));
  };
  return (
    <section aria-busy={!known} data-testid="extras-engine">
      <h3 className="st-h3">Engine</h3>
      {known?.engines.map((e) => (
        <div className="st-agent" key={e.id} data-testid={`engine-${e.id}`}>
          <div>
            <b>{e.name}</b>
            <br />
            <span className="st-muted">{e.line}</span>
          </div>
          {e.id === known.use ? (
            <span className="st-ok">In use</span>
          ) : canEdit ? (
            <button type="button" className="st-btn st-btn--sm" disabled={busy} onClick={() => change(api.useEngine(e.id))} aria-label={`Use ${e.name}`}>
              Use
            </button>
          ) : null}
        </div>
      ))}
      {[failed, ...(known?.problems ?? [])].map(
        (p) =>
          p && (
            <p className="st-bad" role="alert" key={p}>
              {p}
            </p>
          ),
      )}
      {canEdit &&
        (naming ? (
          <form
            className="st-line st-foot ed-x-foot"
            onSubmit={(e) => {
              e.preventDefault();
              change(api.newEngine(String(new FormData(e.currentTarget).get("name"))), (now) => {
                setNaming(false);
                setMade(now.use);
              });
            }}
          >
            <input className="st-in grow" name="name" required maxLength={40} aria-label="Name" placeholder="Our way" autoComplete="off" autoFocus />
            <button type="submit" className="st-btn st-btn--primary" disabled={busy}>
              Make it
            </button>
            <button type="button" className="st-btn st-btn--ghost" disabled={busy} onClick={() => setNaming(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="st-line st-foot ed-x-foot">
            <button type="button" className="st-btn" onClick={() => setNaming(true)} data-testid="engine-new">
              Make your own
            </button>
          </div>
        ))}
      <p className="st-muted st-small ed-x-hint" role="status">
        {made
          ? `It's in inspa/engines/${made} in your project. Change its checks and rules there, in plain words.`
          : "How your agent checks its work before you see it."}
      </p>
    </section>
  );
}
