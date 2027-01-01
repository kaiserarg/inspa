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
