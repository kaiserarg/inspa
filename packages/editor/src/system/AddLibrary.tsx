/**
 * Add a library: the well-known ones, what adding each does to this project, and which one new screens are made with.
 * Nothing happens until Add is pressed; adding is one step that can be undone, and pages that exist are left alone.
 */
import { useEffect, useState } from "react";
import { PanelSearch } from "../panels/PanelParts.js";
import { useCommands, useSession } from "../stores.js";
import type { FoundPackage, KnownLibrary } from "./commands.js";
import { KNOWN } from "./libraries.js";
import { LibraryLogo } from "./LibraryLogo.js";
import { useLibrary, useLibraryApi } from "./libraryView.js";
import { PickDialog } from "./PickDialog.js";

const OWN = "own";

export function AddLibrary() {
  const api = useLibraryApi();
  const { library, libraryEdits } = useCommands();
  const project = useSession((s) => s.project);
  const parts = useLibrary((s) => s.data?.parts.length);
  const [known, setKnown] = useState<{ libraries: KnownLibrary[]; newScreens: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>("shadcn");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; err?: boolean } | null>(null);
  const [found, setFound] = useState<FoundPackage | null>(null);
  const [looking, setLooking] = useState(false);
  const close = () => api.setState({ adding: false });
  const read = () => library!.libraries().then(setKnown, (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }));
  useEffect(() => void read(), []);
  const own = project ? `${project}'s own` : "Your own";
  // They are counted once the Library panel was opened.
  const inUse = parts === undefined ? "Already in use" : `${parts} ${parts === 1 ? "component" : "components"}, already in use`;
  const q = query.trim().toLowerCase();
  const list = (known?.libraries ?? []).filter((l) => !q || l.name.toLowerCase().includes(q) || l.packages.some((p) => p.includes(q)));
  const lib = known?.libraries.find((l) => l.id === picked);
  const current = (known?.newScreens ?? OWN) === picked;
  /** The package that was looked up, while it is the one picked. */
  const other = found && picked === found.name && !lib ? found : null;
  const work = (what: Promise<unknown>, done: string) => {
    setBusy(true);
    setSaid(null);
    what
      .then(
        () => setSaid({ text: done }),
        (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }),
      )
      .then(read)
      .finally(() => setBusy(false));
  };
  const find = () => {
    if (busy || looking || !q) return;
    setLooking(true);
    setSaid(null);
    setFound(null);
    library!
      .findPackage(query.trim())
      .then(
        (f) => {
          setFound(f);
          setPicked(f.known ?? f.name);
        },
        (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }),
      )
      .finally(() => setLooking(false));
  };
  const pick = (id: string) => {
    if (busy) return;
    setPicked(id);
    setSaid(null);
  };
  const name = lib?.name ?? other?.name ?? own;
  const blocked = lib?.blocked ?? other?.blocked;
  const add = lib ?? other;
  const lines = add ? (add.inUse ? ["Already in this project"] : blocked ? [] : add.plan) : [inUse];
  return (
    <PickDialog
      title="Add a library"
      line="Optional. Your own components keep working."
      busy={busy}
      onClose={close}
      testId="library-add-dialog"
      list={
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              find();
            }}
          >
            <PanelSearch value={query} onChange={setQuery} label="Search, or paste a package name" testid="library-add-search" />
          </form>
          <div className="ed-add-rows">
            {!q && (
              <button type="button" aria-pressed={picked === OWN} onClick={() => pick(OWN)}>
                <i style={{ background: "var(--sel)", borderRadius: 8 }} />
                <b>{own}</b>
                <small>{inUse}</small>
                <em>In use</em>
              </button>
            )}
            {list.map((l) => (
              <button key={l.id} type="button" aria-pressed={picked === l.id} onClick={() => pick(l.id)} data-testid={`library-add-${l.id}`}>
                <LibraryLogo id={l.id} size={22} />
                <b>{l.name}</b>
                <small>{KNOWN[l.id]?.line}</small>
                {l.inUse && <em>In use</em>}
              </button>
            ))}
            {q && (
              <button type="button" onClick={find} disabled={looking} data-testid="library-add-find">
                <LibraryLogo id="package" size={22} />
                <b>{looking ? "Looking…" : "Find this package"}</b>
                <small>{query.trim()}</small>
              </button>
            )}
          </div>
        </>
      }
    >
      <h3>{name}</h3>
      <p>{other ? other.description : lib ? (KNOWN[lib.id]?.line ?? "Added by its package name") : "The components your pages use now"}</p>
      {other && (
        <p data-testid="library-add-facts">
          {[other.version && `Version ${other.version}`, other.license && `${other.license} license`, other.needs.length && `Needs ${other.needs.join(", ")}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {known && (
        <>
          {blocked && (
            <p className="ed-add-no" role="status">
              {blocked}
            </p>
          )}
          {!!lines.length && (
            <>
              <h4>{add && !add.inUse ? "What this does" : "In this project"}</h4>
              <ul>
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
          {!blocked && (
            <>
              <h4>Used for</h4>
              <div className="ed-add-for">
                <b>New pages and prototypes</b>
                <span>{current ? `Claude builds them with ${add ? name : "your own components"}. ` : ""}Your existing pages don't change.</span>
              </div>
            </>
          )}
          {lib && (
            <a href={KNOWN[lib.id]?.docs ?? lib.docs} target="_blank" rel="noreferrer">
              {lib.name} documentation
            </a>
          )}
        </>
      )}
      <footer>
        {(said || busy) && (
          <p role={said?.err ? "alert" : "status"} className={said?.err ? "ed-lib-err" : undefined} data-testid="library-add-said">
            {said?.text ?? "Adding it. This can take a minute."}
          </p>
        )}
        <button type="button" className="ed-lib-btn" onClick={close} disabled={busy}>
          {said && !said.err ? "Done" : "Cancel"}
        </button>
        {known && add && !add.inUse && !blocked && (
          <button
            type="button"
            className="ed-lib-btn ed-lib-btn--ink"
            disabled={busy}
            onClick={() => work(libraryEdits!.add(lib?.id ?? name), `${name} is in your project. You can undo this in History.`)}
          >
            Add {name}
          </button>
        )}
        {known && !other && (!lib || lib.inUse) && !current && (
          <button
            type="button"
            className="ed-lib-btn ed-lib-btn--ink"
            disabled={busy}
            onClick={() => work(libraryEdits!.setNewScreens(lib?.id ?? null), `New pages now use ${lib ? name : "your own components"}.`)}
          >
            Use for new pages
          </button>
        )}
      </footer>
    </PickDialog>
  );
}
