// The launcher's last step, an app that already runs, with the project open in another Inspa.
import { cleanup, fireEvent, render, screen as page, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LauncherApiError, type LauncherApi } from "../api.js";
import { Launcher } from "../Launcher.js";
import { withHome } from "../test-home.js";
import { step } from "./devserver.js";

afterEach(cleanup);

it("opens here once the other Inspa is closed, also when the app ran all along", async () => {
  const elsewhere = "This project is already open in another Inspa window or in a terminal.";
  const view = { path: "/work/shop", state: "running", url: "http://localhost:5173/", editorUrl: null };
  let closed = false;
  const api: LauncherApi = {
    get: vi.fn(
      async (path: string) =>
        (path.includes("/logs") ? { lines: [], next: 0 } : path.includes("/fix") ? { status: "none", text: "", files: [] } : view) as never,
    ),
    post: vi.fn(async (path: string) => {
      if (path.endsWith("/take-over")) closed = true;
      if (path.endsWith("/session") && !closed) throw new LauncherApiError(423, elsewhere);
      return view as never;
    }),
    open: vi.fn(async () => ({ editorUrl: "http://127.0.0.1:4600/" })),
  };
  const navigate = vi.fn();
  render(<Launcher steps={[step]} navigate={navigate} pickFolder={async () => "/work/shop"} api={withHome(api, { projects: [] })} />);
  fireEvent.click(page.getByRole("button", { name: "Open a project" }));
  fireEvent.click(await page.findByRole("button", { name: "Close it there and open it here" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("http://127.0.0.1:4600/"), { timeout: 3000 });
});

it("opens the editor the moment the app runs, not at the next poll", async () => {
  const view = (state: string) => ({ path: "/work/shop", state, url: null, editorUrl: null });
  let state = "stopped";
  let appRuns = () => {};
  const held: string[] = [];
  const api: LauncherApi = {
    get: vi.fn(async (path: string) => {
      if (path.includes("/logs")) return { lines: [], next: 0 } as never;
      if (path.includes("while=starting")) {
        held.push(path);
        await new Promise<void>((ok) => (appRuns = ok));
      }
      return view(state) as never;
    }),
    post: vi.fn(async (path: string) => {
      if (path.endsWith("/start")) state = "starting";
      return view(state) as never;
    }),
    open: vi.fn(async () => ({ editorUrl: "http://127.0.0.1:4600/" })),
  };
  const session = () => vi.mocked(api.post).mock.calls.filter(([path]) => path.endsWith("/devserver/session")).length;
  render(<Launcher steps={[step]} navigate={vi.fn()} pickFolder={async () => "/work/shop"} api={withHome(api, { projects: [] })} />);
  fireEvent.click(page.getByRole("button", { name: "Open a project" }));
  await waitFor(() => expect(held).toHaveLength(1));
  expect(session()).toBe(0);
  state = "running";
  appRuns();
  await waitFor(() => expect(session()).toBe(1));
  expect(held).toHaveLength(1); // one ask, held: none was repeated meanwhile
});
