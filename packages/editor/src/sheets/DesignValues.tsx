/**
 * In Create PR: one line when the changed lines hold values that aren't from the design system, which opens the list.
 * It only advises: sending never waits for it. It is under the buttons, so coming in late moves none of them.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { fitFrames } from "../camera.js";
import { canvasSafeArea } from "../canvasCamera.js";
import { overlayLink } from "../layers/overlayLink.js";
import { createPanelCamera } from "../panels/flights.js";
import { useCommands, useDoc, useSession, useViewApi, type DesignValue } from "../stores.js";

/** Room around the page it flies to, as the Screens panel leaves. */
const FIT_MARGIN = 64;
/** How often, and how many times, the element is looked for on a page that is still coming live. */
const SHOW_EVERY_MS = 150;
const SHOW_TRIES = 40;

/** What was kept as it is, by design: closing the pop-up forgets nothing. */
export const keptValues = createStore<Record<string, readonly string[]>>(() => ({}));

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 values aren't from your design system", with rebuilt elements counted as elements. */
export function valuesLine(left: readonly Pick<DesignValue, "kind">[]): string {
  if (!left.length) return "You kept every value as it is";
  const elements = left.filter((v) => v.kind === "rebuilt-component").length;
  const values = left.length - elements;
  const what = [values ? count(values, "value") : "", elements ? count(elements, "element") : ""].filter(Boolean).join(" and ");
  return `${what} ${left.length === 1 ? "isn't" : "aren't"} from your design system`;
}

/** The element written nearest above `line` of `file`, among what the live pages drew. */
export function elementAt(srcs: Readonly<Record<string, readonly string[]>>, file: string, line: number): { frameId: string; src: string } | null {
  let best: { frameId: string; src: string; line: number } | null = null;
  for (const [frameId, list] of Object.entries(srcs)) {
    for (const src of list) {
      const m = /^(.*?):(\d+)(?::\d+)?$/.exec(src);
      if (!m || (m[1] !== file && !m[1]!.endsWith(`/${file}`))) continue;
      const at = Number(m[2]);
      if (at <= line && (!best || at > best.line)) best = { frameId, src, line: at };
    }
  }
  return best && { frameId: best.frameId, src: best.src };
}

export function DesignValues({ design, onShown }: { design: string; onShown: () => void }) {
  const c = useCommands();
  const view = useViewApi();
  const cur = useSession((s) => s.cur);
  const frames = useDoc((s) => s.frames);
  const kept = useStore(keptValues, (s) => s[design]) ?? [];
  const [values, setValues] = useState<DesignValue[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  /** A fix was written: read again. */
  const [fixed, setFixed] = useState(0);

  useEffect(() => {
    let live = true;
    c.designValues?.().then(
      (v) => live && setValues(v),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [c, cur, fixed]);

  if (!values.length) return null;

  const keep = (id: string, on: boolean) => keptValues.setState({ [design]: on ? [...kept, id] : kept.filter((k) => k !== id) });

  const use = async (v: DesignValue) => {
    setBusy(v.id);
    setSaid(null);
    try {
      await c.useToken!(v);
      setValues((all) => all.filter((x) => x.id !== v.id));
    } catch (e) {
      setSaid(e instanceof Error && e.message ? e.message : "Couldn't change it");
    }
    setFixed((n) => n + 1);
    setBusy(null);
  };

  const show = (v: DesignValue) => {
    const link = overlayLink(view);
    const find = () => (link ? elementAt(link.store.getState().srcs, v.file, v.line) : null);
    const now = find();
    // A page that is only a picture has drawn no elements yet: fly to the one that draws the file, then look again.
    const frame = frames.find((f) => (now ? f.id === now.frameId : f.route === v.route));
    if (!link || !frame) return setSaid("Couldn't tell which page this is on. Open the page, then try again.");
    onShown();
    view.getState().select(frame.id);
    const canvas = document.querySelector<HTMLElement>('[data-testid="editor-canvas"]');
    if (canvas) {
      const s = canvasSafeArea(canvas);
      const insets = { top: s.top + FIT_MARGIN, right: s.right + FIT_MARGIN, bottom: s.bottom + FIT_MARGIN, left: s.left + FIT_MARGIN };
      const size = { w: canvas.clientWidth, h: canvas.clientHeight };
      createPanelCamera(view, () => size).fly(fitFrames([frame], size.w, size.h, insets));
    }
    let left = SHOW_TRIES;
    const pick = () => {
      // Something else was picked meanwhile: leave it.
      if (view.getState().selected !== frame.id) return;
      const found = find();
      const ref = found && link.resolve(found.frameId, found.src, 0);
      if (ref) return link.store.getState().select(ref);
      if (--left > 0) setTimeout(pick, SHOW_EVERY_MS);
    };
    pick();
  };

  const left = values.filter((v) => !kept.includes(v.id));
  return (
    <div className="v-pr-values" data-testid="handoff-values">
      <button type="button" className="v-pr-values-line" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="handoff-values-line">
        {valuesLine(left)}
      </button>
      {open && (
        <ul>
          {values.map((v) => {
            const isKept = kept.includes(v.id);
            const element = v.kind === "rebuilt-component";
            return (
              <li key={v.id} data-testid="handoff-value">
                <div>
                  <code>{v.value}</code>
                  <span className="v-pr-mono">
                    {v.file}:{v.line}
                  </span>
                </div>
                <p>
                  {isKept
                    ? "Kept on purpose. The pull request will say so."
                    : v.token
                      ? `${element ? "Shared component" : "Nearest token"}: ${v.token}`
                      : "No token is near it."}
                </p>
                <div>
                  {!isKept && v.usable && c.useToken && (
                    <button type="button" className="ip-kit-btn v-pr-sm" disabled={busy !== null} onClick={() => void use(v)}>
                      Use it
                    </button>
                  )}
                  {/\.[jt]sx$/.test(v.file) && (
                    <button type="button" className="ip-kit-btn v-pr-sm" onClick={() => show(v)}>
                      Show on the page
                    </button>
                  )}
                  <button type="button" className="ip-kit-btn v-pr-sm" onClick={() => keep(v.id, !isKept)}>
                    {isKept ? "Don't keep it" : "Keep as it is"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {said && <p role="alert">{said}</p>}
    </div>
  );
}
