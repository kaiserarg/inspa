/**
 * The empty canvas's other ways in (SH-6, PF "Open anything"): Point at a route puts one page of the running app on the
 * canvas, Add a preview URL says how to open a deployed preview or staging build with the repo clone on disk (#851).
 */
import { runInspaCommand } from "@inspa/protocol";
import { useState } from "react";
import "@inspa/kit/sheets.css";
import { Sheet } from "../sheets/Sheet.js";
import { useCommands } from "../stores.js";

export function RouteSheet({ onClose, closing }: { onClose: () => void; closing: boolean }) {
  const { addPages } = useCommands();
  const [path, setPath] = useState("/");
  const ok = path.startsWith("/") && !/\s/.test(path);
  return (
    <Sheet size="md" title="Open another page" subtitle="Enter the page's address in your app" onClose={onClose} closing={closing} testId="route-sheet">
      <form
        className="ed-home-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok || !addPages) return;
          addPages([path.trim()]);
          onClose();
        }}
      >
        <input aria-label="Address" placeholder="/invoices/1" value={path} onChange={(e) => setPath(e.target.value)} data-testid="route-input" />
        <button type="submit" className="v-sb p" disabled={!ok || !addPages} data-testid="route-add">
          Add to the canvas
        </button>
      </form>
      <p className="v-imp-never">If the page shows one item, include its ID, like /invoices/1.</p>
    </Sheet>
  );
}

export function PreviewUrlSheet({ onClose, closing }: { onClose: () => void; closing: boolean }) {
  const [url, setUrl] = useState("");
  const [repo, setRepo] = useState("");
  const ok = /^https?:\/\/[^\s/]+/i.test(url.trim()) && repo.trim() !== "";
  const args = `--url ${ok ? url.trim() : "<preview url>"}`;
  // The Mac app carries its own CLI and puts it on PATH when asked (apps/desktop, cli_shim.rs).
  const how =
    "__TAURI__" in window && navigator.platform.startsWith("Mac")
      ? `Choose Install the inspa command in the inspa menu, then open it from a terminal in this repo: inspa ${args}`
      : `Open it from a terminal in this repo: ${runInspaCommand(args)}`;
  return (
    <Sheet
      size="md"
      title="Add a preview URL"
      subtitle="A deployed preview or staging build, with this repo on disk"
      onClose={onClose}
      closing={closing}
      testId="preview-sheet"
    >
      <form
        className="ed-home-form"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <input
          type="url"
          aria-label="Preview URL"
          placeholder="https://preview.example.dev"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          data-testid="preview-input"
        />
        <input
          aria-label="The repo's clone"
          placeholder="Its repository address, or the clone's folder"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          data-testid="preview-repo"
        />
        <button type="submit" className="v-sb p" disabled={!ok} data-testid="preview-add">
          Add
        </button>
      </form>
      <p className="v-imp-never" data-testid="preview-note">
        {how}
      </p>
      <p className="v-imp-never">
        Inspa opens the preview and matches it to the code in your clone. Edits are saved to the clone and show up here after you redeploy the preview.
      </p>
    </Sheet>
  );
}
