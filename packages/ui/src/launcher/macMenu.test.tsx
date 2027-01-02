// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMacMenu, type MacMenuHost, type MenuClick, type MenuState } from "./macMenu.js";

const said: MenuState[] = [];
const win = window as Window & { __TAURI__?: object; __inspaMenu?: (ask: MenuClick, path?: string) => void };

beforeEach(() => {
  said.length = 0;
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => "MacIntel" });
  win.__TAURI__ = { core: { invoke: async (_: string, args: { state: MenuState }) => void said.push(args.state) } };
});
afterEach(() => {
  cleanup();
  delete win.__TAURI__;
});

const host = (active: string | null) => ({
  menu: { recent: [{ path: "/a", name: "a" }], open: vi.fn(), openRecent: vi.fn(), show: vi.fn() },
  active,
  ask: vi.fn(),
  home: vi.fn(),
  closeTab: vi.fn(),
});

let heard: ReturnType<typeof useMacMenu>;
function Menu({ h }: { h: MacMenuHost }) {
  heard = useMacMenu(h);
  return <input aria-label="field" />;
}

it("says what can be used on Home and in a tab, and when a field has the focus", async () => {
  const home = host(null);
  const view = render(<Menu h={home} />);
  await waitFor(() => expect(said.at(-1)).toMatchObject({ tab: false, editor: false, undo: false, text: false, recent: home.menu.recent }));
  view.getByLabelText("field").focus();
  await waitFor(() => expect(said.at(-1)).toMatchObject({ text: true }));
  view.getByLabelText("field").blur();
  view.rerender(<Menu h={{ ...home, active: "t1" }} />);
  await waitFor(() => expect(said.at(-1)).toMatchObject({ tab: true, editor: false, text: false }));
  heard("t1", { undo: true, redo: true, text: false });
  await waitFor(() => expect(said.at(-1)).toMatchObject({ tab: true, editor: true, undo: true, redo: true }));
});

it("sends each item to the tab in front, or to Home when none is", () => {
  const home = host(null);
  const view = render(<Menu h={home} />);
  win.__inspaMenu!("settings");
  win.__inspaMenu!("report");
  win.__inspaMenu!("undo");
  win.__inspaMenu!("shortcuts");
  win.__inspaMenu!("open");
  win.__inspaMenu!("recent", "/a");
  expect(home.menu.show.mock.calls).toEqual([["settings"], ["report"]]);
  expect(home.menu.open).toHaveBeenCalledOnce();
  expect(home.menu.openRecent).toHaveBeenCalledWith("/a");
  expect(home.ask).not.toHaveBeenCalled();

  const tab = host("t1");
  view.rerender(<Menu h={tab} />);
  for (const ask of ["settings", "shortcuts", "help", "report", "undo", "redo"] as const) win.__inspaMenu!(ask);
  expect(tab.ask.mock.calls.map((c) => c[1])).toEqual(["settings", "shortcuts", "help", "report", "undo", "redo"]);
  expect(tab.menu.show).not.toHaveBeenCalled();
  win.__inspaMenu!("home");
  win.__inspaMenu!("close-tab");
  expect(tab.home).toHaveBeenCalledOnce();
  expect(tab.closeTab).toHaveBeenCalledOnce();
});

it("stays out of the way where there is no Mac menu bar", () => {
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => "Win32" });
  render(<Menu h={host(null)} />);
  expect(win.__inspaMenu).toBeUndefined();
  expect(said).toEqual([]);
});
