/**
 * Components as live tiles. One that can't be drawn on its own is left out: every tile is first drawn out of sight and
 * takes its place once it shows something, so a list never fills with empty boxes. Also a library's own screen: its
 * parts in this project, and shadcn/ui's other parts with a button to add each.
 */
import { useEffect, useRef, useState } from "react";
import { PanelSearch } from "../panels/PanelParts.js";
import { useCommands } from "../stores.js";
import type { LibraryGroup, LibraryPart } from "./commands.js";
import { LibraryLogo } from "./LibraryLogo.js";
import { libraryOf, OWN } from "./LibraryPick.js";
import { useDrawnParts, useLibrary, useLibraryApi } from "./libraryView.js";
import { usual, words } from "./model.js";
import { allow, type Asking, mustAsk, PlanAsk } from "./registryParts.js";
import { Previews, Tile } from "./Previews.js";

export const usesLine = (n: number) => `${n} ${n === 1 ? "use" : "uses"}`;

/** How many of a library's parts show where the project's other libraries have to fit too. */
export const FEW = 8;

/** `few`: the {@link FEW} most used ones that can be drawn; no more than that are drawn to find them. */
export function PartTiles({ parts: all, few }: { parts: readonly LibraryPart[]; few?: boolean }) {
  const { go } = useLibraryApi().getState();
  const onDrawn = useDrawnParts();
  const drawn = useLibrary((s) => s.drawn);
  const preview = useLibrary((s) => s.data!.preview);
  // Without a page to draw them on nothing says which can be drawn, so all of them are listed.
  const shown = (p: LibraryPart) => !preview || drawn[p.id] === "drawn";
  let room = few ? FEW : Infinity;
  const parts = few ? all.filter((p) => drawn[p.id] !== "alone" && room-- > 0) : all;
  const waiting = !!preview && parts.some((p) => !drawn[p.id]);
  return (
    <>
      <Previews className="ed-lc-parts" onDrawn={onDrawn}>
        {parts.map((p) => (
          <button
            key={p.id}
            type="button"
            className={shown(p) ? undefined : "ed-lc-away"}
            title={p.about ?? p.description}
            onClick={() => go({ at: "component", id: p.id })}
            data-testid={shown(p) ? "library-part" : undefined}
            data-name={p.name}
          >
            <Tile cell={{ key: p.id, id: p.id, props: usual(p), ...(shown(p) ? {} : { away: true }) }} />
            <span>
              <b>{words(p.name)}</b>
              <small>{p.uses ? usesLine(p.uses) : "Not used yet"}</small>
            </span>
          </button>
        ))}
      </Previews>
      {waiting && !parts.some(shown) && (
        <p className="ed-lc-none" role="status">
          Loading previews…
        </p>
      )}
      {!waiting && !!all.length && !parts.some(shown) && <p className="ed-lc-none">These components only work inside your pages, so there's no preview.</p>}
    </>
  );
}

/** One library the project uses, as a place to look through it. */
export function LibraryScreen({ group }: { group: LibraryGroup }) {
  const all = useLibrary((s) => s.data!.parts);
  const own = group.id === OWN;
  const parts = all.filter((p) => libraryOf(p) === group.id);
  return (
    <div className="ed-stage-in" data-testid="library-group">
      <header className="ed-lc-top ed-lc-lib">
        <LibraryLogo id={group.id} size={22} />
        <h2>{group.name}</h2>
        <span>{parts.length ? "Click one to try it or change it" : "None of its components are in this project yet"}</span>
        {group.docs && (
          <a className="ed-lib-btn" href={group.docs} target="_blank" rel="noreferrer">
            Website
          </a>
        )}
      </header>
      {!!parts.length && (
        <section className="ed-lc" aria-label="In this project">
          {!own && (
            <header>
              <h3>In this project</h3>
              {parts.every((p) => p.from && p.uses) && <span>Shown the way your pages use them</span>}
            </header>
          )}
          <PartTiles parts={parts} />
        </section>
      )}
      {!!group.missing.length && <Missing group={group} />}
      {group.registry && <RegistryMissing group={group} />}
    </div>
  );
}

/** What a library added by its link has for the project: Add copies it in, asking the first time. */
function RegistryMissing({ group }: { group: LibraryGroup }) {
  const { library, libraryEdits } = useCommands();
  const { go } = useLibraryApi().getState();
  const list = useLibrary((s) => s.registry?.find((l) => l.id === group.id));
  const parts = useLibrary((s) => s.data!.parts);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const wanted = useRef<string | null>(null);
  /** Answers the box when the screen goes. */
  const cancel = useRef(() => {});
  useEffect(() => () => cancel.current(), []);
  // Added and read again: straight to it.
  useEffect(() => {
    const part = wanted.current && parts.find((p) => p.library === group.id && p.file.replace(/^.*\/|\.\w+$/g, "") === wanted.current);
    if (part) go({ at: "component", id: part.id });
  }, [parts, group.id, go]);
  if (!list) return null;
  if (list.error)
    return (
      <p className="ed-lib-err" role="alert">
        Couldn't read what {group.name} has. {list.error}
      </p>
    );
  if (!list.parts.length) return null;
  const add = async (name: string) => {
    setAdding(name);
    setSaid(null);
    try {
      const plan = await library!.planPart(list.link, name);
      if (mustAsk(list.link, plan)) {
        const yes = await new Promise<boolean>((answer) => {
          cancel.current = () => answer(false);
          setAsking({ plan, from: group.name, answer });
        });
        setAsking(null);
        if (!yes) return;
        allow(list.link);
      }
      wanted.current = name;
      await libraryEdits!.addFrom(plan.plan);
    } catch (e) {
      wanted.current = null;
      setSaid(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(null);
    }
  };
  const q = query.trim().toLowerCase();
  const shown = list.parts.filter((p) => p.title.toLowerCase().includes(q) || p.name.includes(q) || p.description.toLowerCase().includes(q));
  return (
    <section className="ed-lc" aria-label={`More from ${group.name}`} data-testid="library-missing">
      <header>
        <h3>More from {group.name}</h3>
        <span>Inspa copies what you add into your code. You can undo it.</span>
      </header>
      {list.parts.length > 9 && <PanelSearch value={query} onChange={setQuery} label={`Search ${group.name}`} testid="library-missing-search" />}
      {said && (
        <p className="ed-lib-err" role="alert">
          {said}
        </p>
      )}
      {asking && <PlanAsk {...asking} />}
      <ul className="ed-lc-more">
        {shown.map((p) => (
          <li key={p.name}>
            <span>
              <b>{p.title}</b>
              <small>{p.description}</small>
            </span>
            {libraryEdits && (
              <button
                type="button"
                className="ed-lib-btn ed-lib-btn--sm"
                disabled={!!adding}
                aria-label={`Add ${p.title}`}
                onClick={() => void add(p.name)}
                data-testid="library-add-part"
                data-name={p.name}
              >
                {adding === p.name ? "Adding…" : "Add"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="ed-lc-none">Nothing matches "{query.trim()}".</p>}
    </section>
  );
}

/** shadcn/ui's parts that aren't in the project: each says what it is for, and Add copies it in. */
function Missing({ group }: { group: LibraryGroup }) {
  const { libraryEdits } = useCommands();
  const { go } = useLibraryApi().getState();
  const parts = useLibrary((s) => s.data!.parts);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; err?: boolean } | null>(null);
  const wanted = useRef<string | null>(null);
  // Added and read again: straight to it.
  useEffect(() => {
    const part = wanted.current && parts.find((p) => p.library === group.id && p.file.replace(/^.*\/|\.\w+$/g, "") === wanted.current);
    if (part) go({ at: "component", id: part.id });
  }, [parts, group.id, go]);
  const q = query.trim().toLowerCase();
  const list = group.missing.filter((m) => !q || words(m.name).toLowerCase().includes(q) || m.line.toLowerCase().includes(q));
  const add = (name: string) => {
    setAdding(name);
    setSaid(null);
    wanted.current = name;
    libraryEdits!.addParts([name]).then(
      () => setAdding(null),
      (e: unknown) => {
        wanted.current = null;
        setAdding(null);
        setSaid({ text: e instanceof Error ? e.message : String(e), err: true });
      },
    );
  };
  return (
    <section className="ed-lc" aria-label={`More from ${group.name}`} data-testid="library-missing">
      <header>
        <h3>More from {group.name}</h3>
        <span>Inspa copies what you add into your code. You can undo it.</span>
      </header>
      {group.missing.length > 9 && <PanelSearch value={query} onChange={setQuery} label={`Search ${group.name}`} testid="library-missing-search" />}
      {said && (
        <p className="ed-lib-err" role="alert">
          {said.text}
        </p>
      )}
      <ul className="ed-lc-more">
        {list.map((m) => (
          <li key={m.name}>
            <span>
              <b>{words(m.name)}</b>
              <small>{m.line}</small>
            </span>
            {libraryEdits && (
              <button
                type="button"
                className="ed-lib-btn ed-lib-btn--sm"
                disabled={!!adding}
                aria-label={`Add ${words(m.name)}`}
                onClick={() => add(m.name)}
                data-testid="library-add-part"
                data-name={m.name}
              >
                {adding === m.name ? "Adding…" : "Add"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!list.length && <p className="ed-lc-none">Nothing matches "{query.trim()}".</p>}
    </section>
  );
}
