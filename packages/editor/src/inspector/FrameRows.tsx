/**
 * IN-15 Frame rows (master doc > E09 Inspector): Size, Theme, Height and Links out, read from the
 * frame facts and written through FrameCommands (the same commands the header chips call). A row whose command the host
 * leaves out is disabled.
 */
import { useEffect, useState } from "react";
import { SHOW_LINKS } from "../alpha.js";
import type { Frame } from "../doc.js";
import { useAppViewports, useFrameCommands, useFrameFacts, useHasThemes } from "../frames/facts.js";
import { resizeTo } from "../frames/resizeTo.js";
import { currentRow, sizeChipLine, sizeRows, THEMES, themeLabel } from "../frames/sizes.js";
import { COMING_SOON } from "../frames/commands.js";
import { useDoc, useView, useViewApi } from "../stores.js";
import "./field.css";
import { parseTyped } from "./fieldModel.js";

function Row({ label, children, id }: { label: string; children: React.ReactNode; id: string }) {
  return (
    <label className="v-f" data-testid={`editor-inspector-frame-${id}`}>
      <span className="k">{label}</span>
      {children}
    </label>
  );
}

export function FrameRows({ frame }: { frame: Frame }) {
  const facts = useFrameFacts(frame.id);
  const commands = useFrameCommands();
  const viewports = useAppViewports();
  const hasThemes = useHasThemes();
  const simple = useView((s) => s.depth === "draft");
  const arrows = useDoc((s) => s.arrows);
  const frames = useDoc((s) => s.frames);
  const view = useViewApi();
  if (!facts) return null;
  const width = facts.viewport ?? frame.w;
  const rows = sizeRows(viewports, simple, frame.h);
  const on = currentRow(rows, width, frame.h);
  const out = arrows.filter((a) => a.from === frame.id);
  const nameOf = (id: string) => frames.find((f) => f.id === id)?.name ?? id;
  return (
    <div className="v-sec" data-testid="editor-inspector-frame-rows">
      <span className="v-sh">Frame</span>
      <Row label="Size" id="size">
        <select
          className="val"
          aria-label="Size"
          value={on ?? "custom"}
          disabled={!commands.resize}
          title={commands.resize ? undefined : COMING_SOON}
          onChange={(e) => {
            const r = rows.find((x) => x.id === e.target.value);
            if (r) resizeTo(commands, frame, r.width, r.height, frames);
          }}
        >
          {!on && <option value="custom">{sizeChipLine(width, frame.h, viewports, simple)}</option>}
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
              {r.hint ? ` ${r.hint}` : ""}
            </option>
          ))}
        </select>
      </Row>
      {hasThemes && !frame.draft && (
        <Row label="Theme" id="theme">
          <select
            className="val"
            aria-label="Theme"
            value={facts.theme}
            disabled={!commands.setTheme}
            title={commands.setTheme ? undefined : COMING_SOON}
            onChange={(e) => commands.setTheme?.(frame.id, e.target.value as typeof facts.theme)}
          >
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {themeLabel(t.id)}
              </option>
            ))}
          </select>
        </Row>
      )}
      <HeightRow key={frame.id} height={Math.round(frame.h)} resize={commands.resize && ((h) => commands.resize?.(frame.id, frame.w, h))} />
      {SHOW_LINKS && out.length > 0 && (
        <div className="v-sec" data-testid="editor-inspector-frame-links">
          <span className="v-sh">
            Links out<span className="n">{out.length}</span>
          </span>
          {out.map((a, i) => (
            <button key={`${a.to}-${i}`} type="button" className="v-f" data-testid="editor-inspector-frame-link" onClick={() => view.getState().select(a.to)}>
              <span className="k">{a.text || "Link"}</span>
              <span className="val">{nameOf(a.to)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The frame's height: ↵ or leaving it resizes. A sum works too (`+200`, `800*2`). */
function HeightRow({ height, resize }: { height: number; resize: ((h: number) => void) | undefined }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const back = () => {
    setDraft(null);
    setWrong(null);
  };
  useEffect(back, [height]);
  const commit = () => {
    if (!draft?.trim()) return back();
    const typed = parseTyped(draft, [], { raw: `${height}px` }, "px");
    if (!typed || typeof typed !== "object" || !("raw" in typed)) return setWrong("Can't read that as a height.");
    const h = Math.round(parseFloat(typed.raw));
    if (!(h >= 120)) return setWrong("A screen is at least 120 px high.");
    back();
    if (h !== height) resize?.(h);
  };
  return (
    <div className="ed-f-wrap">
      <Row label="Height" id="height">
        <input
          className="val"
          inputMode="decimal"
          aria-label="Height in px"
          aria-invalid={wrong ? true : undefined}
          value={draft ?? String(height)}
          disabled={!resize}
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value);
            setWrong(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape" && draft !== null) {
              e.preventDefault();
              e.stopPropagation();
              back();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setDraft(String((parseFloat(draft ?? "") || height) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
            }
          }}
          onBlur={commit}
        />
        <span className="u">px</span>
      </Row>
      {wrong && (
        <p className="ed-f-note" role="status" data-testid="editor-inspector-height-wrong">
          {wrong}
        </p>
      )}
    </div>
  );
}
