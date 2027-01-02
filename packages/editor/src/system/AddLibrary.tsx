/**
 * Add a library: the well-known ones, what adding each does to this project, and which one new pages are made with.
 * Nothing happens until Add is pressed; adding is one step that can be undone, and pages that exist are left alone.
 */
import { useEffect, useState } from "react";
import { namedAgent } from "../history/turns.js";
import { PanelSearch } from "../panels/PanelParts.js";
import { useCommands, useSession } from "../stores.js";
import type { FoundLink, FoundPackage, KnownLibrary, LibraryEdits, LibraryKeyInfo, LinkedLibrary } from "./commands.js";
import { KNOWN } from "./libraries.js";
import { KEY_FORM, LibraryKeyForm, LibraryKeyLine } from "./LibraryKey.js";
import { LibraryLogo } from "./LibraryLogo.js";
import { useLibrary, useLibraryApi } from "./libraryView.js";
import { PickDialog } from "./PickDialog.js";

const OWN = "own";

/** An address, a registry's name or a `shadcn add` command: the host says when it is a package after all. */
const LINK = /^(?:\$\s+)?(?:(?:npx|pnpm|yarn|bunx|bun|npm)\s.*\bshadcn\b|https?:\/\/|@[\w-]+(?:\/|$)|[\w-]+(?:\.[\w-]+)+\/)|\{name\}/i;
const isCommand = (text: string) => /^(?:\$\s+)?(?:npx|pnpm|yarn|bunx|bun|npm)\s.*\bshadcn\b/.test(text);

export function AddLibrary() {
  const api = useLibraryApi();
  const { library, libraryEdits } = useCommands();
  const project = useSession((s) => s.project);
  const agent = useSession((s) => s.facts.agent);
  const parts = useLibrary((s) => s.data?.parts.length);
  const [known, setKnown] = useState<{ libraries: KnownLibrary[]; linked?: LinkedLibrary[]; newScreens: string | null } | null>(null);
  const [link, setLink] = useState<FoundLink | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>("shadcn");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; err?: boolean } | null>(null);
  const [found, setFound] = useState<FoundPackage | null>(null);
  const [looking, setLooking] = useState(false);
  /** The library that asks for a key. `text`: what led to it, to read again once it has one. */
  const [asks, setAsks] = useState<{ ask: LibraryKeyInfo; refused?: boolean; text?: string } | null>(null);
  const close = () => api.setState({ adding: false });
  const read = () => library!.libraries().then(setKnown, (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }));
  useEffect(() => void read(), []);
  const own = project ? `${project}'s own` : "Your own";
  // They are counted once the Library panel was opened.
  const inUse = parts === undefined ? "Already in use" : `${parts} ${parts === 1 ? "component" : "components"}, already in use`;
  const q = query.trim().toLowerCase();
  const list = (known?.libraries ?? []).filter((l) => !q || l.name.toLowerCase().includes(q) || l.packages.some((p) => p.includes(q)));
  const lib = known?.libraries.find((l) => l.id === picked);
  /** The package that was looked up, while it is the one picked. */
  const other = found && picked === found.name && !lib ? found : null;
  const from = link && picked === `link:${link.id}` ? link : null;
  const linked = (known?.linked ?? []).filter((l) => !q || l.name.toLowerCase().includes(q) || l.title.toLowerCase().includes(q));
  const kept = known?.linked?.find((l) => picked === `kept:${l.name}`);
  const current = (known?.newScreens ?? OWN) === (kept?.name ?? picked);
  const text = query.trim();
  const isLink = LINK.test(text);
  const work = (what: Promise<unknown>, done: string, after?: () => void) => {
    setBusy(true);
    setSaid(null);
    what
      .then(
        () => {
          after?.();
          setSaid({ text: done });
        },
        (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }),
      )
      .then(read)
      .finally(() => setBusy(false));
  };
  const find = (text = query.trim()) => {
    if (busy || looking || !text) return;
    const isLink = LINK.test(text);
    setLooking(true);
    setSaid(null);
    setFound(null);
    setLink(null);
    setAsks(null);
    const asPackage = () =>
      library!.findPackage(text).then((f) => {
        setFound(f);
        setPicked(f.known ?? f.name);
      });
    const looked = isLink
      ? library!.findLink(text).then(({ found: f, needsKey }) => {
          if (needsKey) {
            setPicked("key");
            return setAsks({ ask: needsKey, refused: needsKey.refused, text });
          }
          if (!f) return asPackage();
          setLink(f);
          setPicked(`link:${f.id}`);
        })
      : asPackage();
    looked.catch((e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true })).finally(() => setLooking(false));
  };
  const giveKey = (key: Parameters<LibraryEdits["useKey"]>[0]) => {
    setBusy(true);
    setSaid(null);
    libraryEdits!
      .useKey(key)
      .then(
        () => {
          const { text } = asks!;
          setAsks(null);
          if (text) setAgain(text);
          else setSaid({ text: "Your new key works." });
        },
        (e: unknown) => setSaid({ text: e instanceof Error ? e.message : String(e), err: true }),
      )
      .then(read)
      .finally(() => setBusy(false));
  };
  // Read once the dialog isn't busy with the key any more.
  const [again, setAgain] = useState<string | null>(null);
  useEffect(() => {
    if (busy || !again) return;
    setAgain(null);
    find(again);
  }, [busy, again]);
  const pick = (id: string) => {
    if (busy) return;
    setAsks(null);
    setPicked(id);
    setSaid(null);
  };
  const name = asks ? asks.ask.address.split("/")[0]! : (from?.title ?? kept?.title ?? lib?.name ?? other?.name ?? own);
  const blocked = from?.blocked ?? lib?.blocked ?? other?.blocked;
  const add = lib ?? other;
  const byLink = from ?? kept;
  const lines = from ? from.plan : kept ? [`Kept as ${kept.name}`] : add ? (add.inUse ? ["Already in this project"] : blocked ? [] : add.plan) : [inUse];
  /** The kept name of what is shown, to remove it again. */
  const removable = kept?.name ?? (from?.kept ? from.name : undefined);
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
            <PanelSearch value={query} onChange={setQuery} label="Search, or paste a name or link" testid="library-add-search" />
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
            {linked.map((l) => (
              <button
                key={l.name}
                type="button"
                aria-pressed={picked === `kept:${l.name}`}
                onClick={() => pick(`kept:${l.name}`)}
                data-testid={`library-linked-${l.name}`}
              >
                <LibraryLogo id="package" size={22} />
                <b>{l.title}</b>
                <small>{l.name}</small>
                <em>In use</em>
              </button>
            ))}
            {q && (
              <button type="button" onClick={() => find()} disabled={looking} data-testid="library-add-find">
                <LibraryLogo id="package" size={22} />
                <b>{looking ? "Looking…" : !isLink ? "Find this package" : isCommand(text) ? "Read this command" : "Read this link"}</b>
                <small>{text}</small>
              </button>
            )}
          </div>
        </>
      }
    >
      <h3>{name}</h3>
      {asks ? (
        <LibraryKeyForm key={asks.ask.id} ask={asks.ask} refused={asks.refused} busy={busy} onKey={giveKey} />
      ) : (
        <>
          <p>
            {byLink
              ? "A library of components you copy into your project"
              : other
                ? other.description
                : lib
                  ? (KNOWN[lib.id]?.line ?? "Added by its package name")
                  : "The components your pages use now"}
          </p>
          {byLink && (
            <p data-testid="library-add-facts">
              {[
                byLink.parts !== undefined && `${from?.more ? "More than " : ""}${byLink.parts} ${byLink.parts === 1 ? "component" : "components"}`,
                from?.part && `Names ${from.part}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {other && (
            <p data-testid="library-add-facts">
              {[
                other.version && `Version ${other.version}`,
                other.license && `${other.license} license`,
                other.needs.length && `Needs ${other.needs.join(", ")}`,
              ]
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
                  <h4>{(from && from.canAdd) || (add && !add.inUse) ? "What this does" : "In this project"}</h4>
                  <ul>
                    {lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
              {!blocked && !from && (
                <>
                  <h4>Used for</h4>
                  <div className="ed-add-for">
                    <b>New pages and prototypes</b>
                    <span>
                      {current ? `${namedAgent(agent, "start")} builds them with ${add || kept ? name : "your own components"}. ` : ""}Your existing pages don't
                      change.
                    </span>
                  </div>
                </>
              )}
              {byLink?.key && (
                <LibraryKeyLine
                  info={byLink.key}
                  busy={busy}
                  onReplace={() => {
                    setSaid(null);
                    setAsks({ ask: byLink.key!, ...(from ? { text } : {}) });
                  }}
                  onRemove={() =>
                    work(libraryEdits!.removeKey(byLink.key!.id), "Your key was removed from this computer.", () => {
                      setLink(null);
                      if (from) setPicked(from.kept ? `kept:${from.name}` : "shadcn");
                    })
                  }
                />
              )}
              {byLink?.link && (
                <a href={byLink.link} target="_blank" rel="noreferrer">
                  {byLink.link.replace(/^https:\/\//, "").replace(/\/$/, "")}
                </a>
              )}
              {lib && (
                <a href={KNOWN[lib.id]?.docs ?? lib.docs} target="_blank" rel="noreferrer">
                  {lib.name} documentation
                </a>
              )}
            </>
          )}
        </>
      )}
      <footer>
        {(said || busy) && (
          <p role={said?.err ? "alert" : "status"} className={said?.err ? "ed-lib-err" : undefined} data-testid="library-add-said">
            {said?.text ?? (asks ? "Trying the key…" : "Adding it. This can take a minute.")}
          </p>
        )}
        <button type="button" className="ed-lib-btn" onClick={close} disabled={busy}>
          {said && !said.err ? "Done" : "Cancel"}
        </button>
        {asks && (
          <button type="submit" form={KEY_FORM} className="ed-lib-btn ed-lib-btn--ink" disabled={busy}>
            Use this key
          </button>
        )}
        {!asks && removable && (
          <button
            type="button"
            className="ed-lib-btn"
            disabled={busy}
            onClick={() =>
              work(libraryEdits!.removeLink(removable), `${name} was removed. Components you copied stay.`, () => {
                setLink(null);
                setPicked("shadcn");
              })
            }
          >
            Remove
          </button>
        )}
        {!asks && from?.canAdd && (
          <button
            type="button"
            className="ed-lib-btn ed-lib-btn--ink"
            disabled={busy}
            onClick={() =>
              work(libraryEdits!.addLink(from.id), `${from.part ?? from.title} is in your project. You can undo this in History.`, () => {
                setLink(null);
                setPicked(from.name ? `kept:${from.name}` : "shadcn");
              })
            }
          >
            Add {from.part ?? from.title}
          </button>
        )}
        {!asks && known && add && !from && !kept && !add.inUse && !blocked && (
          <button
            type="button"
            className="ed-lib-btn ed-lib-btn--ink"
            disabled={busy}
            onClick={() => work(libraryEdits!.add(lib?.id ?? name), `${name} is in your project. You can undo this in History.`)}
          >
            Add {name}
          </button>
        )}
        {!asks && known && !other && !from && (!lib || lib.inUse) && !current && (
          <button
            type="button"
            className="ed-lib-btn ed-lib-btn--ink"
            disabled={busy}
            onClick={() => work(libraryEdits!.setNewScreens(kept?.name ?? lib?.id ?? null), `New pages now use ${lib || kept ? name : "your own components"}.`)}
          >
            Use for new pages
          </button>
        )}
      </footer>
    </PickDialog>
  );
}
