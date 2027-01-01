/**
 * A newer Inspa, as the desktop app says it (apps/desktop, updater.rs): it looks and downloads by itself, and tells
 * this page by setting `window.__INSPA_UPDATE__` and firing `inspa:update`. A browser has none, and neither has a build
 * without an update key.
 */
import { useSyncExternalStore } from "react";

export type Update = { current: string } & (
  | { state: "idle" | "checking" | "latest" }
  | { state: "downloading"; version: string; percent: number | null }
  | { state: "ready" | "installing"; version: string }
  | { state: "failed"; step: "check" | "download" | "install"; error: string }
);

/** Opens the update dialog. The desktop app's own menu fires it too. */
export const SHOW_UPDATE = "inspa:update-show";
export const showUpdate = (): void => void window.dispatchEvent(new Event(SHOW_UPDATE));

export const RELEASES = "https://github.com/kaiserarg/inspa/releases";

interface DesktopWindow {
  __INSPA_UPDATE__?: Update;
  __TAURI__?: { core?: { invoke?: (cmd: string, args: object) => Promise<unknown> } };
}

const now = (): Update | null => (window as DesktopWindow).__INSPA_UPDATE__ ?? null;
const listen = (on: () => void) => {
  window.addEventListener("inspa:update", on);
  return () => window.removeEventListener("inspa:update", on);
};
export const useUpdate = (): Update | null => useSyncExternalStore(listen, now);

export const isDesktop = (): boolean => "__TAURI__" in window;

/** Both answer at once; what comes of them is in {@link useUpdate}. */
export async function askShell(cmd: "update_check" | "update_install"): Promise<void> {
  await (window as DesktopWindow).__TAURI__?.core?.invoke?.(cmd, {});
}
