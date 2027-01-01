/** Light or dark for Inspa itself, in one press. System, which follows the computer, is in Settings. */
import { useCallback, useSyncExternalStore } from "react";
import { tip } from "../surfaces/tips.js";
import { readTheme, switchTheme, writeTheme } from "./theme.js";

const osDark = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null);

const shown = (): "light" | "dark" => {
  const theme = readTheme();
  return theme === "system" ? (osDark()?.matches ? "dark" : "light") : theme;
};

function subscribe(changed: () => void): () => void {
  const themed = new MutationObserver(changed);
  themed.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const os = osDark();
  os?.addEventListener?.("change", changed);
  return () => {
    themed.disconnect();
    os?.removeEventListener?.("change", changed);
  };
}

/** Inspa's own theme as it shows now. */
export const useThemeNow = () => useSyncExternalStore(subscribe, shown);

export function ThemeToggle({ className, side }: { className: string /** In the editor: where its tooltip goes. */; side?: "right" }) {
  const now = useThemeNow();
  const other = now === "dark" ? "light" : "dark";
  const label = other === "dark" ? "Dark mode" : "Light mode";
  const flip = useCallback(() => switchTheme(() => writeTheme(other)), [other]);
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      {...(side ? tip(label, undefined, side) : { title: label })}
      data-testid="theme-toggle"
      data-theme-now={now}
      onClick={flip}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {now === "dark" ? (
          <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z" />
        ) : (
          <>
            <circle cx="8" cy="8" r="2.75" />
            <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
          </>
        )}
      </svg>
    </button>
  );
}
