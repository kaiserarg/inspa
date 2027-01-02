/**
 * The + of the message box: files, a Figma design, a picture of what is picked, and everything the project has to call
 * on (skills, MCP servers, saved context, pages and components). One field searches all of it.
 */
import { shownKeys } from "../singleKeys.js";
import { useRef, useState, type ReactNode } from "react";
import { keyText } from "../keyText.js";
import { ComposerPop } from "./ComposerPop.js";

export interface PlusItem {
  id: string;
  label: string;
  key?: string;
  icon: string;
  run: () => void;
}

export interface PlusRow {
  id: string;
  label: string;
  /** What it is, in a few words; search reads it too. */
  note?: string;
  run: () => void;
}

export interface PlusGroup {
  id: string;
  label: string;
  icon: string;
  /** Null while it is being read. */
  rows: readonly PlusRow[] | null;
  /** With nothing in it. */
  empty: string;
  /** Where more of these come from. */
  more?: { label: string; run: () => void };
}

/** How many rows a group shows, and how many of each group a search shows. */
const SHOWN = 60;
const FOUND = 5;

/** The rows with every word of `query` in their name or note, those whose name starts with it first. */
export function findRows(rows: readonly PlusRow[], query: string): PlusRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  const words = q.split(/\s+/);
  const starts = (r: PlusRow) => (r.label.toLowerCase().startsWith(q) ? 0 : 1);
  return rows.filter((r) => words.every((w) => `${r.label} ${r.note ?? ""}`.toLowerCase().includes(w))).sort((a, b) => starts(a) - starts(b));
}

export function PlusMenu({
  root,
  items,
  groups,
  onClose,
}: {
  root: HTMLElement | null;
  items: readonly PlusItem[];
  groups: readonly PlusGroup[];
  onClose: () => void;
}) {
  const [at, setAt] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const group = groups.find((g) => g.id === at);
  const go = (id: string | null) => {
    setAt(id);
    setQuery("");
    field.current?.focus();
  };
  const searching = query.trim() !== "";
  const actions = group ? [] : items.filter((i) => i.label.toLowerCase().includes(query.trim().toLowerCase()));
  const found = searching && !group ? groups.map((g) => ({ g, rows: findRows(g.rows ?? [], query).slice(0, FOUND) })).filter((f) => f.rows.length) : [];
  const inside = group ? findRows(group.rows ?? [], query).slice(0, SHOWN) : [];
  const row = (g: PlusGroup, r: PlusRow) => (
    <button key={r.id} type="button" role="menuitem" className="v-li" data-testid={`composer-plus-${g.id}-${r.id}`} title={r.note} onClick={r.run}>
      <span className="ed-plus-name">{r.label}</span>
      {r.note && <span className="ed-plus-note">{r.note}</span>}
    </button>
  );
  return (
    <ComposerPop root={root} opener="composer-plus" label="Add to the message" testId="composer-plus-menu" onClose={onClose} className="ed-plus">
      <div className="ed-plus-top">
        {group && (
          <button type="button" className="v-cib" aria-label="Back" data-testid="composer-plus-back" onClick={() => go(null)}>
            <Icon d="M9.5 4L5.5 8l4 4" />
          </button>
        )}
        <input
          ref={field}
          className="ed-model-find"
          data-autofocus=""
          data-testid="composer-plus-search"
          aria-label={group ? `Search ${group.label}` : "Search"}
          placeholder={group ? `Search ${group.label}` : "Search"}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && searching) {
              e.preventDefault();
              list.current?.querySelector<HTMLElement>("[role=menuitem]")?.click();
            } else if (e.key === "Backspace" && !query && group) {
              e.preventDefault();
              go(null);
            }
          }}
        />
      </div>
      <div ref={list} role="menu" aria-label={group?.label ?? "Add"} className="ed-plus-list" key={at ?? "all"}>
        {actions.map((i) => (
          <button key={i.id} type="button" role="menuitem" className="v-li" data-testid={`composer-plus-${i.id}`} onClick={i.run}>
            <Icon d={i.icon} />
            <span>{i.label}</span>
            {shownKeys(i.key) && <span className="k2">{keyText(i.key!)}</span>}
          </button>
        ))}
        {!group && !searching && (
          <>
            <div className="v-sep" role="separator" />
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                className="v-li"
                data-testid={`composer-plus-${g.id}`}
                onClick={() => go(g.id)}
              >
                <Icon d={g.icon} />
                <span>{g.label}</span>
                <span className="ed-plus-go">
                  {g.rows?.length ? g.rows.length : null}
                  <Icon d="M6.5 4l4 4-4 4" />
                </span>
              </button>
            ))}
          </>
        )}
        {found.map(({ g, rows }) => (
          <Section key={g.id} label={g.label}>
            {rows.map((r) => row(g, r))}
          </Section>
        ))}
        {inside.map((r) => row(group!, r))}
        {group && !inside.length && <div className="v-mnote">{!group.rows ? "Loading" : searching ? "No matches" : group.empty}</div>}
        {!group && searching && !actions.length && !found.length && <div className="v-mnote">No matches</div>}
        {group?.more && (
          <>
            <div className="v-sep" role="separator" />
            <button type="button" role="menuitem" className="v-li" data-testid={`composer-plus-${group.id}-more`} onClick={group.more.run}>
              <span>{group.more.label}</span>
            </button>
          </>
        )}
      </div>
    </ComposerPop>
  );
}

const Section = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="group" aria-label={label}>
    <div className="v-gh">{label}</div>
    {children}
  </div>
);

const Icon = ({ d }: { d: string }) => (
  <svg
    className="ed-plus-ic"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
