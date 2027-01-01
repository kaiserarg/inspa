/** The one confirm dialog (master doc › E12 Surfaces, SF-7), of the editor and of Home: `confirm()` resolves true or false. */
import "@inspa/kit/surfaces.css";
import "./confirm.css";
import { liquid, originAt } from "@inspa/kit/motion";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";

export interface ConfirmOptions {
  title: string;
  body?: string;
  /** The action's word ("Reset"), never "OK"; Cancel is always there. */
  action: string;
  danger?: boolean;
  /** A second way on, between Cancel and the action ("Don't save"). */
  other?: string;
  /**
   * Where focus goes back to, and what the dialog rises from, when the control that asked is gone by then (a popover
   * row that closed its popover). Defaults to the focused element.
   */
  opener?: HTMLElement | null;
}

type Answer = "action" | "other" | null;

interface Pending extends ConfirmOptions {
  resolve: (answer: Answer) => void;
  /** Where focus goes back to when it closes (focus returns to where it came from). */
  opener: HTMLElement | null;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Asks the person; one at a time (a second ask answers the first with no). */
export const confirm = (opts: Omit<ConfirmOptions, "other">): Promise<boolean> => ask(opts).then((answer) => answer === "action");

/** The same with a second way on; null is Cancel. */
export function ask(opts: ConfirmOptions): Promise<Answer> {
  const active = typeof document === "undefined" ? null : document.activeElement;
  const opener = pending?.opener ?? opts.opener ?? (active instanceof HTMLElement && active !== document.body ? active : null);
  pending?.resolve(null);
  return new Promise<Answer>((resolve) => {
    pending = { ...opts, resolve, opener };
    emit();
  });
}

function settle(answer: Answer) {
  const p = pending;
  pending = null;
  emit();
  p?.opener?.focus();
  p?.resolve(answer);
}

/**
 * V3-11 MO-SF-10: the confirm comes from the button that asked (it scales up a little about that button's middle);
 * with no opener on screen it scales about its own. Reduced motion: liquid's fade.
 */
function useConfirmMotion(ref: RefObject<HTMLElement | null>, p: unknown) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !p) return;
    const opener = (p as { opener?: HTMLElement | null }).opener;
    const r = opener?.isConnected ? opener.getBoundingClientRect() : null;
    void liquid.enter(el, { spring: "glide", ...(r && r.width > 0 && r.height > 0 ? { origin: originAt(el, r) } : {}) });
  }, [ref, p]);
}

export function ConfirmDialog() {
  const p = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => pending,
    () => null,
  );
  const box = useRef<HTMLDivElement>(null);
  useConfirmMotion(box, p);
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        // Tab goes from button to button, never behind the dialog.
        const all = [...(box.current?.querySelectorAll("button") ?? [])];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        all.at((at + (e.shiftKey ? -1 : 1)) % all.length)?.focus();
      }
      if (e.key !== "Escape") return;
      // Esc closes only this, the top surface, at once.
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      settle(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [p]);
  if (!p) return null;
  const shown = (
    <div className="ed-confirm-scrim" onPointerDown={() => settle(null)}>
      <div
        ref={box}
        className="v-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ed-confirm-t"
        aria-describedby={p.body ? "ed-confirm-d" : undefined}
        data-testid="editor-confirm"
        data-surface="dialog"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <b className="t" id="ed-confirm-t">
          {p.title}
        </b>
        {p.body && <p id="ed-confirm-d">{p.body}</p>}
        <div className="a">
          {/* biome-ignore lint/a11y/noAutofocus: a dialog puts focus on its safe choice */}
          <button type="button" onClick={() => settle(null)} data-testid="editor-confirm-cancel" autoFocus>
            Cancel
          </button>
          {p.other && (
            <button type="button" onClick={() => settle("other")} data-testid="editor-confirm-other">
              {p.other}
            </button>
          )}
          <button type="button" className={p.danger ? "danger" : "p"} onClick={() => settle("action")} data-testid="editor-confirm-ok">
            {p.action}
          </button>
        </div>
      </div>
    </div>
  );
  // Asked from a dialog, it opens in that: what is outside one can't be pressed while it is open.
  const over = p.opener?.closest<HTMLElement>("dialog[open]");
  return over ? createPortal(shown, over) : shown;
}
