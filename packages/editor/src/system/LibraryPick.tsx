/**
 * Which of the project's libraries to look at, when it has more than one: its own components and each library it uses.
 * A row of them over the library's screens, and a menu in the narrow Assets panel.
 */
import { useMemo, useRef, useState } from "react";
import { useLibrary, useLibraryApi } from "./libraryView.js";
import { LibraryLogo } from "./LibraryLogo.js";
import { Popover } from "../surfaces/Popover.js";
import type { LibraryPart } from "./commands.js";

/** The project's own components, among the ids of the libraries it uses. */
export const OWN = "own";
export const libraryOf = (p: LibraryPart) => p.library ?? OWN;

/** The project's own components, when it has any, and each library it uses. */
export function useLibraries(): ReadonlyArray<{ id: string; name: string }> {
  const data = useLibrary((s) => s.data);
  return useMemo(() => (data ? [...(data.parts.some((p) => !p.library) ? [{ id: OWN, name: "Your own" }] : []), ...data.groups] : []), [data]);
}

/** Over the library's screens: all of them, or one. */
export function LibraryRow() {
  const { go } = useLibraryApi().getState();
  const libraries = useLibraries();
  const at = useLibrary((s) => (s.at.at === "library" ? s.at.id : null));
  const looking = useLibrary((s) => !!s.query);
  if (libraries.length < 2 || looking) return null;
  const button = (id: string | null, name: string) => (
    <button
      key={id ?? ""}
      type="button"
      className="ed-lib-btn ed-lib-btn--sm ed-lib-btn--ghost"
      aria-pressed={at === id}
      onClick={() => go(id ? { at: "library", id } : { at: "everything" })}
      data-testid="library-pick"
      data-id={id ?? "all"}
    >
      {id && <LibraryLogo id={id} size={14} />}
      {name}
    </button>
  );
  return (
    <nav className="ed-lib-row" aria-label="Libraries in this project">
      {button(null, "All")}
      {libraries.map((l) => button(l.id, l.name))}
    </nav>
  );
}

/** In Assets. `libraries` are the ones with something to show; `value` null is all of them. */
export function LibraryMenu({
  libraries,
  value,
  onPick,
}: {
  libraries: ReadonlyArray<{ id: string; name: string }>;
  value: string | null;
  onPick: (id: string | null) => void;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const now = libraries.find((l) => l.id === value);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) opener.current?.focus();
  };
  return (
    <>
      <button
        ref={opener}
        type="button"
        className="ed-lib-btn ed-lib-btn--sm ed-as-which"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Library: ${now?.name ?? "All libraries"}`}
        onClick={() => setOpen(!open)}
        data-testid="assets-which"
      >
        {now && <LibraryLogo id={now.id} size={14} />}
        <span>{now?.name ?? "All libraries"}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 6.5 8 10l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <Popover
          anchor={() => opener.current}
          label="Library"
          role="menu"
          onClose={close}
          className="v-menu ed-as-libs"
          keepOpenOn="[data-testid=assets-which]"
        >
          {[{ id: null, name: "All libraries" }, ...libraries].map((l) => (
            <button
              key={l.id ?? ""}
              type="button"
              role="menuitemradio"
              aria-checked={l.id === (now?.id ?? null)}
              className={`v-li${l.id === (now?.id ?? null) ? " v-li--on" : ""}`}
              onClick={() => {
                onPick(l.id);
                close(true);
              }}
            >
              {l.id && <LibraryLogo id={l.id} size={16} />}
              <span>{l.name}</span>
              {l.id === (now?.id ?? null) && (
                <svg className="v-tick" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 8.5l3 3 6-7" />
                </svg>
              )}
            </button>
          ))}
        </Popover>
      )}
    </>
  );
}
