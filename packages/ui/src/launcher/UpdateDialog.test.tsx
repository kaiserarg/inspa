import { act, cleanup, fireEvent, render, screen as page } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TabsWindow } from "./Tabs.js";
import { NO_TABS, tabsReducer, type Tabs } from "./openTabs.js";
import { showUpdate, type Update } from "./update.js";

const invoke = vi.fn(async (_cmd: string, _args: object): Promise<unknown> => null);
beforeEach(() => void vi.stubGlobal("__TAURI__", { core: { invoke } }));
afterEach(() => {
  cleanup();
  invoke.mockReset().mockResolvedValue(null);
  delete (window as { __INSPA_UPDATE__?: Update }).__INSPA_UPDATE__;
  vi.unstubAllGlobals();
});

/** As the desktop app says it (update_state.rs). */
const shell = (u: Update) =>
  act(() => {
    (window as { __INSPA_UPDATE__?: Update }).__INSPA_UPDATE__ = u;
    window.dispatchEvent(new Event("inspa:update"));
  });
const current = "0.3.0";
const shop = {
  id: "shop",
  root: "/work/shop",
  url: "http://127.0.0.1:4555/?tab=shop",
  loads: 0,
  project: "Shop",
  slug: null,
  name: null,
  working: true,
  news: false,
};

function Window({ first }: { first: Tabs }) {
  const [state, dispatch] = useReducer(tabsReducer, first);
  return (
    <TabsWindow state={state} dispatch={dispatch} onGo={vi.fn()} end={null}>
      <p>Projects</p>
    </TabsWindow>
  );
}
const open = () => act(() => showUpdate());

it("shows the Update button only once an update is downloaded", () => {
  render(<Window first={NO_TABS} />);
  for (const u of [{ state: "idle" }, { state: "latest" }, { state: "downloading", version: "0.4.0", percent: 10 }] as const) {
    shell({ current, ...u });
    expect(page.queryByTestId("update-ready")).toBeNull();
  }
  shell({ current, state: "ready", version: "0.4.0" });
  fireEvent.click(page.getByTestId("update-ready"));
  expect(page.getByText("Inspa 0.4.0 is ready to install")).toBeTruthy();
  expect(invoke).not.toHaveBeenCalled();
});

it("looks when it is opened, then says how far it is", () => {
  render(<Window first={NO_TABS} />);
  shell({ current, state: "latest" });
  open();
  expect(invoke).toHaveBeenCalledWith("update_check", {});
  expect(page.getByText("You have version 0.3.0.")).toBeTruthy();
  shell({ current, state: "downloading", version: "0.4.0", percent: 40 });
  expect(page.getByRole("progressbar", { hidden: true }).getAttribute("aria-valuenow")).toBe("40");
});

it("lets every tab write its last change before it installs, and warns of an agent at work", async () => {
  render(<Window first={{ tabs: [shop], active: "shop" }} />);
  const frame = page.getByTestId<HTMLIFrameElement>("tab-frame");
  const told = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => undefined);
  shell({ current, state: "ready", version: "0.4.0" });
  open();
  expect(page.getByTestId("update-working").textContent).toContain("still working in Shop");
  fireEvent.click(page.getByTestId("update-install"));
  expect(told).toHaveBeenCalledWith({ type: "inspa:window-close" }, "http://127.0.0.1:4555");
  expect(invoke).not.toHaveBeenCalled();
  act(
    () =>
      void window.dispatchEvent(
        new MessageEvent("message", { data: { type: "inspa:tab-ready-to-close" }, origin: "http://127.0.0.1:4555", source: frame.contentWindow }),
      ),
  );
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("update_install", {}));
});

it("says what failed, and offers to try again or to download it by hand", () => {
  render(<Window first={NO_TABS} />);
  shell({ current, state: "checking" });
  open();
  shell({ current, state: "failed", step: "download", error: "connection reset" });
  expect(page.getByText("Couldn't download the update")).toBeTruthy();
  expect(page.getByRole("alert", { hidden: true }).textContent).toBe("connection reset");
  expect(page.getByText("Download it yourself").getAttribute("href")).toMatch(/\/releases\/latest$/);
  fireEvent.click(page.getByText("Try again"));
  expect(invoke).toHaveBeenLastCalledWith("update_check", {});
});

it("a build that can't update says so", () => {
  render(<Window first={NO_TABS} />);
  open();
  expect(page.getByText("This copy of Inspa can't update itself")).toBeTruthy();
  expect(invoke).not.toHaveBeenCalled();
});
