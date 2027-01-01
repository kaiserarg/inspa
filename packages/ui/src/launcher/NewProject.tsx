/** New project: a React app with its own parts in a look you choose, on a library, with nothing ready-made, or with another project's. */
import { Dialog, External, KNOWN, LibraryLogo, Segments } from "@inspa/editor/settings";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { LauncherApi } from "./api.js";
import { ORIGINAL, pictureUrl, type HomeProject } from "./projects.js";

// The values are the server's (packages/cli/src/launcher/starter.ts); here they draw the preview.
const COLORS = [
  { id: "ink", label: "Ink", hex: "#18181b" }, // allow-raw-hex: a colour the new project is made in
  { id: "indigo", label: "Indigo", hex: "#4f46e5" }, // allow-raw-hex: a colour the new project is made in
  { id: "blue", label: "Blue", hex: "#1d6fd8" }, // allow-raw-hex: a colour the new project is made in
  { id: "green", label: "Green", hex: "#15803d" }, // allow-raw-hex: a colour the new project is made in
  { id: "teal", label: "Teal", hex: "#0f766e" }, // allow-raw-hex: a colour the new project is made in
  { id: "orange", label: "Orange", hex: "#c2410c" }, // allow-raw-hex: a colour the new project is made in
  { id: "pink", label: "Pink", hex: "#be185d" }, // allow-raw-hex: a colour the new project is made in
] as const;
const CORNERS = [
  { id: "square", label: "Square", px: 2 },
  { id: "soft", label: "Soft", px: 8 },
  { id: "round", label: "Round", px: 18 },
] as const;
const LETTERING = [
  { id: "plain", label: "Sans", font: "system-ui, sans-serif" },
  { id: "bookish", label: "Serif", font: "Georgia, serif" },
  { id: "technical", label: "Mono", font: "ui-monospace, Consolas, monospace" },
] as const;
const LIBRARIES = [
  { id: "shadcn", name: "shadcn/ui" },
  { id: "mui", name: "Material UI" },
  { id: "radix", name: "Radix Themes" },
  { id: "mantine", name: "Mantine" },
  { id: "chakra", name: "Chakra UI" },
  { id: "heroui", name: "HeroUI" },
  { id: "antd", name: "Ant Design" },
  { id: "react-aria", name: "React Aria" },
] as const;

const WAYS = [
  { id: "own", title: "Basic components", line: "Button, table and more" },
  { id: "library", title: "A library", line: "shadcn/ui and others" },
  { id: "custom", title: "No library", line: "An empty app, all custom" },
  { id: "project", title: "Another project", line: "A copy of one you have" },
] as const;

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "new-project";

/** How long a grey bar of the wireframe is. */
const bar = (w: number | string) => ({ "--w": typeof w === "number" ? `${w}px` : w }) as CSSProperties;

export function NewProject({
  api,
  projects,
  pickFolder,
  onMade,
  onClose,
}: {
  api: LauncherApi;
  projects: HomeProject[];
  pickFolder: (() => Promise<string | null>) | null;
  onMade: (path: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  /** Where projects go; the folder follows the name until it is typed. */
  const [root, setRoot] = useState("");
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const [way, setWay] = useState<(typeof WAYS)[number]["id"]>("own");
  const [color, setColor] = useState<(typeof COLORS)[number]["id"]>("indigo");
  const [corners, setCorners] = useState<(typeof CORNERS)[number]["id"]>("soft");
  const [lettering, setLettering] = useState<(typeof LETTERING)[number]["id"]>("plain");
  const others = projects.filter((p) => !p.missing);
  const [from, setFrom] = useState(others[0]?.path ?? "");
  const [library, setLibrary] = useState<(typeof LIBRARIES)[number]["id"]>("shadcn");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ folder: string }>("/api/launcher/new").then(
      (r) => setRoot(r.folder),
      () => {}, // the folder is typed
    );
  }, [api]);

  // Closed while it is being made: the server takes away what it wrote, and nothing opens.
  const making = useRef<AbortController | null>(null);
  useEffect(() => () => making.current?.abort(), []);

  const folder = typedFolder ?? (root ? `${root}${root.includes("\\") ? "\\" : "/"}${slug(name)}` : "");
  const elsewhere = from !== "" && !others.some((p) => p.path === from);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const { signal } = (making.current = new AbortController());
    try {
      const start =
        way === "own" ? { look: { color, corners, lettering } } : way === "library" ? { library } : way === "custom" ? { custom: true } : { copyOf: from };
      const made = await api.post<{ path: string }>("/api/launcher/new", { name: name.trim(), folder: folder.trim(), ...start }, signal);
      if (signal.aborted) return;
      making.current = null;
      onMade(made.path);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const look = {
    "--np-color": COLORS.find((c) => c.id === color)!.hex,
    "--np-radius": `${CORNERS.find((c) => c.id === corners)!.px}px`,
    "--np-font": LETTERING.find((c) => c.id === lettering)!.font,
  } as CSSProperties;

  return (
    <Dialog label="New project" top={72} width={800} testId="new-project" onClose={onClose}>
      <form className="np" onSubmit={(e) => void create(e)}>
        <h2>New project</h2>
        <div className="np-two">
          <label className="st-lab">
            Name
            <input
              className="st-in"
              autoFocus
              required
              maxLength={80}
              value={name}
              placeholder="Client portal"
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="st-lab">
            Folder
            <input className="st-in" required value={folder} autoComplete="off" spellCheck={false} onChange={(e) => setTypedFolder(e.target.value)} />
          </label>
        </div>
        <fieldset>
          <legend>Start with</legend>
          <div className="np-ways">
            {WAYS.map((w) => (
              <button key={w.id} type="button" className="st-pick" aria-pressed={way === w.id} onClick={() => setWay(w.id)}>
                <b>{w.title}</b>
                <span className="st-muted st-small">{w.line}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="np-pane" data-way={way}>
          {way === "own" ? (
            <div className="np-own">
              <div className="np-look">
                <fieldset>
                  <legend>Color</legend>
                  <div className="np-colors">
                    {COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-label={c.label}
                        title={c.label}
                        aria-pressed={color === c.id}
                        style={{ background: c.hex }}
                        onClick={() => setColor(c.id)}
                      />
                    ))}
                  </div>
                </fieldset>
                <div className="st-lab">
                  Corners
                  <Segments label="Corners" value={corners} choices={CORNERS} onChange={setCorners} />
                </div>
                <div className="st-lab">
                  Font
                  <Segments label="Font" value={lettering} choices={LETTERING} onChange={setLettering} />
                </div>
              </div>
              <figure className="np-wire">
                <figcaption>Preview</figcaption>
                <div className="np-wf" style={look} role="img" aria-label="A sketch of a page in the color, corners and font you picked">
                  <div className="np-wf-row np-wf-nav">
                    <i />
                    <i style={bar(46)} />
                    <span className="grow" />
                    <i style={bar(26)} />
                    <i style={bar(26)} />
                  </div>
                  <span className="np-wf-name">Page title</span>
                  <i style={bar("72%")} />
                  <div className="np-wf-cards">
                    {[0, 1, 2].map((n) => (
                      <div key={n} className="np-wf-card">
                        <span className="np-wf-pic" />
                        <i style={bar("60%")} />
                      </div>
                    ))}
                  </div>
                  <div className="np-wf-row">
                    <span className="np-wf-btn np-wf-btn--main">
                      <i style={bar(44)} />
                    </span>
                    <span className="np-wf-btn">
                      <i style={bar(36)} />
                    </span>
                  </div>
                </div>
              </figure>
            </div>
          ) : null}
          {way === "custom" ? <p className="st-muted">No ready-made components or styles. You make them as you design.</p> : null}
          {way === "project" ? (
            <>
              {others.length ? (
                <div className="np-two">
                  {others.map((p) => (
                    <button key={p.path} type="button" className="st-pick np-project" aria-pressed={from === p.path} onClick={() => setFrom(p.path)}>
                      {p.picture === null ? null : <img src={pictureUrl(p.path, ORIGINAL, p.picture)} alt="" />}
                      <span>
                        <b>{p.name}</b>
                        <span className="st-mono st-muted">{p.path}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              {pickFolder ? (
                <p>
                  <button type="button" className="st-btn st-btn--sm" onClick={() => void pickFolder().then((p) => p && setFrom(p))}>
                    {others.length ? "Choose another folder" : "Choose a folder"}
                  </button>{" "}
                  {elsewhere ? <span className="st-mono">{from}</span> : null}
                </p>
              ) : (
                <label className="st-lab">
                  {others.length ? "Or another folder" : "Folder to copy"}
                  <input
                    className="st-in"
                    value={elsewhere ? from : ""}
                    placeholder="Full path"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
              )}
              <p className="st-muted st-small">Pages are copied too. The original stays as it is.</p>
            </>
          ) : null}
          {way === "library" ? (
            <div className="np-libs">
              {LIBRARIES.map((l) => (
                <div key={l.id} className="np-lib">
                  <button type="button" className="st-pick" aria-pressed={library === l.id} onClick={() => setLibrary(l.id)}>
                    <LibraryLogo id={l.id} size={28} />
                    <b>{l.name}</b>
                    <span className="st-muted st-small">{KNOWN[l.id]!.line}</span>
                  </button>
                  <a href={KNOWN[l.id]!.docs} target="_blank" rel="noreferrer" aria-label={`${l.name} docs`} title={`See ${l.name}'s components`}>
                    Docs <External />
                  </a>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {error ? (
          <p className="st-bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="st-line np-foot">
          <span className="grow" />
          <button type="button" className="st-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="st-btn st-btn--primary" disabled={busy || !name.trim() || !folder.trim() || (way === "project" && !from.trim())}>
            {busy ? "Creating…" : "Create project"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
