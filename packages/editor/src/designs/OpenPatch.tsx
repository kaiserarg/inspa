/**
 * Open a patch: someone else's changes, as a new design. It is code that runs on this computer once the design opens, so
 * this says what it changes and asks first, with the focus on Cancel. One that doesn't fit says which files.
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { PATCH_MAX_BYTES, type PatchPlan } from "@inspa/protocol";
import { Sheet } from "../sheets/Sheet.js";
import { useCommands, useSession } from "../stores.js";
import { plural, why } from "./model.js";
import { patchStore } from "./patchFile.js";
import { CHANGE, FileName } from "./PutIn.js";
import "./designs.css";

export function OpenPatch({ onClose, closing }: { onClose: () => void; closing: boolean }) {
  const { file, opening: busy } = useStore(patchStore);
  const project = useSession((s) => s.project) ?? "this project";
  const { designs: cmd } = useCommands();
  const [plan, setPlan] = useState<PatchPlan | null>(null);
  const [error, setError] = useState<{ text: string; final: boolean } | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  // After the sheet's own effect, which takes the focus to its first control.
  useEffect(() => cancel.current?.focus(), []);
  useEffect(() => {
    if (!file || !cmd || closing) return;
    let live = true;
    setPlan(null);
    setError(null);
    const look =
      file.size > PATCH_MAX_BYTES
        ? Promise.reject(new Error(`This patch is over ${PATCH_MAX_BYTES / 1_000_000} MB, so it wasn't opened.`))
        : cmd.planPatch(file);
    look.then(
      (p) => live && setPlan(p),
      (e: unknown) => live && setError({ text: why(e, "Couldn't read the patch"), final: true }),
    );
    return () => {
      live = false;
    };
  }, [file, cmd, closing]);

  if (!file || !cmd) return null;
  const problem = plan?.problem ?? (error?.final ? { error: error.text, files: [] } : null);
  const open = async () => {
    patchStore.setState({ opening: true });
    setError(null);
    try {
      // The canvas loads again on the new design, or it opens in a tab of its own.
      await cmd.openPatch(file);
      onClose();
    } catch (e) {
      setError({ text: why(e, "Couldn't open the patch"), final: !!(e as { made?: boolean }).made });
    } finally {
      patchStore.setState({ opening: false });
    }
  };
  const shut = () => {
    if (!busy) onClose();
  };
  return (
    <Sheet
      size="md"
      title={problem ? "This patch can't be opened" : `Open this patch in ${project}?`}
      subtitle={file.name}
      onClose={shut}
      closing={closing}
      testId="open-patch"
      footer={
        <>
          <span className="ds-note" role={error && !error.final ? "alert" : undefined} data-error={error && !error.final ? "" : undefined}>
            {error && !error.final ? error.text : problem ? "" : "It becomes a new design. Your other designs and your own files stay as they are."}
          </span>
          <button type="button" className="ip-kit-btn" ref={cancel} aria-disabled={busy || undefined} onClick={shut} data-testid="open-patch-cancel">
            {problem ? "Close" : "Cancel"}
          </button>
          {problem ? null : (
            <button type="button" className="ip-kit-btn ip-kit-btn--primary" disabled={!plan || busy} onClick={() => void open()} data-testid="open-patch-go">
              {busy ? "Opening…" : "Open patch"}
            </button>
          )}
        </>
      }
    >
      <div className="ds-put">
        {problem ? (
          <>
            <p className="ds-note" data-error="" role="alert" data-testid="open-patch-problem">
              {problem.error}
            </p>
            <Files files={problem.files.map((f) => ({ file: f }))} label="Files it is about" />
          </>
        ) : !plan ? (
          <p className="ds-quiet" role="status">
            Checking the patch…
          </p>
        ) : (
          <>
            <p className="ds-box" data-testid="open-patch-runs">
              <span>Opening it runs its code on this computer. Only open it if you trust the person who made it.</span>
            </p>
            <section aria-labelledby="open-patch-files">
              <h3 id="open-patch-files">{`It changes ${plural(plan.files.length, "file")}`}</h3>
              {plan.older ? <p className="ds-quiet">The design starts from the version of your app the patch was made on, not from your last commit.</p> : null}
              <Files files={plan.files} label="Files it changes" />
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}

function Files({ files, label }: { files: readonly { file: string; change?: keyof typeof CHANGE }[]; label: string }) {
  if (!files.length) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a long list scrolls, also by keyboard
    <section className="ds-files" aria-label={label} tabIndex={0}>
      <ul>
        {files.map((f) => (
          <li key={f.file} data-testid="open-patch-file">
            <FileName file={f.file} />
            {f.change ? <span className="ds-what">{CHANGE[f.change]}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
