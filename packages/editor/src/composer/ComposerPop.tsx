/** A popover of the message box, over the button that opened it. It is drawn in the editor's root, so the left panel doesn't clip it. */
import { useCallback, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MENU_ROWS, Popover } from "../surfaces/Popover.js";

/** On every popover here: a press or focus inside one is still inside the message box. */
export const POP_ATTR = "ed-cpop";
export const inComposerPop = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest(`.${POP_ATTR}`);

export function ComposerPop({
  root,
  opener,
  label,
  testId,
  onClose,
  className,
  children,
}: {
  root: HTMLElement | null;
  /** The test id of the button it sits over. */
  opener: string;
  label: string;
  testId: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const anchor = useCallback(() => root?.querySelector<HTMLElement>(`[data-testid="${opener}"]`) ?? null, [root, opener]);
  if (!root) return null;
  // Up and down walk the rows from anywhere in it, the search field too.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(MENU_ROWS)];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const up = e.key === "ArrowUp";
    rows[at < 0 ? (up ? rows.length - 1 : 0) : (at + (up ? rows.length - 1 : 1)) % rows.length]!.focus();
  };
  return createPortal(
    <Popover
      anchor={anchor}
      label={label}
      role="dialog"
      followSize
      onClose={onClose}
      testId={testId}
      className={`${POP_ATTR}${className ? ` ${className}` : ""}`}
    >
      <div className="ed-cpop-in" onKeyDown={onKeyDown}>
        {children}
      </div>
    </Popover>,
    root,
  );
}
