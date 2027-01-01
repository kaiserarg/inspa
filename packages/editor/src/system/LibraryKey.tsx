/** A library that only answers with a key: the form that asks for it, and the line that says there is one. */
import { useState } from "react";
import { Segments } from "../settings/Dialog.js";
import "../extras/extras.css";
import type { LibraryEdits, LibraryKeyInfo } from "./commands.js";

export const KEY_FORM = "ed-lib-key";
type KeyIn = LibraryKeyInfo["in"];
/** What most libraries call it. */
const USUAL: Record<KeyIn, string> = { header: "Authorization", param: "token" };

export function LibraryKeyForm({
  ask,
  refused,
  busy,
  onKey,
}: {
  ask: LibraryKeyInfo;
  /** It had a key, which doesn't work any more. */
  refused?: boolean;
  busy: boolean;
  onKey: (key: Parameters<LibraryEdits["useKey"]>[0]) => void;
}) {
  const [sent, setSent] = useState<KeyIn>(ask.in);
  const [name, setName] = useState(ask.name);
  return (
    <form
      id={KEY_FORM}
      className="ed-x-form"
      data-testid="library-key-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onKey({ for: ask.id, key: String(new FormData(e.currentTarget).get("key") ?? ""), in: sent, name });
      }}
    >
      <p>
        {refused ? "This library didn't accept your key. Paste another one." : "This library only opens with a key. You get it from whoever runs the library."}
      </p>
      <label className="st-lab">
        Key
        <input className="st-in" name="key" type="password" required autoFocus autoComplete="off" spellCheck={false} disabled={busy} />
      </label>
      <div className="st-lab">
        Sent as
        <Segments
          label="Sent as"
          value={sent}
          choices={[
            { id: "header", label: "A header" },
            { id: "param", label: "Part of the address" },
          ]}
          onChange={(to) => {
            if (name === USUAL[sent]) setName(USUAL[to]);
            setSent(to);
          }}
        />
      </div>
      <label className="st-lab">
        {sent === "header" ? "Name of the header" : "Name in the address"}
        <input className="st-in" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
        <small>The library's own instructions say which. If they don't, leave it as it is.</small>
      </label>
      <p className="ed-add-no">Your key stays on this computer, outside your project. Inspa sends it only to {ask.address}.</p>
    </form>
  );
}

export function LibraryKeyLine({ info, busy, onReplace, onRemove }: { info: LibraryKeyInfo; busy: boolean; onReplace: () => void; onRemove: () => void }) {
  return (
    <>
      <h4>Your key</h4>
      <p data-testid="library-key">Kept on this computer, and sent only to {info.address}</p>
      <div className="ed-lib-keys">
        <button type="button" className="ed-lib-btn" disabled={busy} onClick={onReplace}>
          Replace key
        </button>
        <button type="button" className="ed-lib-btn" disabled={busy} onClick={onRemove}>
          Remove key
        </button>
      </div>
    </>
  );
}
