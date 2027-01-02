// The check render of a change made while the screenshot browser is still being resolved (the first change right after a
// project opened): the page is rendered once the browser is there, or the step says that it was not. Never silence.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkStep, ScreenshotBrowser } from "@inspa/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CheckBrowser, closeCheckRenderBrowser, pageRenderer } from "./check-render.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "inspa-check-browser-"));
});
afterEach(async () => {
  vi.useRealTimers();
  await closeCheckRenderBrowser();
  await rm(root, { recursive: true, force: true });
});

/** A browser whose pages load and show nothing wrong; `closed` counts its closes. */
function fakeBrowser() {
  const page = {
    on: () => undefined,
    emulateMedia: async () => undefined,
    goto: async () => undefined,
    evaluate: async () => undefined,
    waitForLoadState: async () => undefined,
    waitForTimeout: async () => undefined,
    screenshot: async () => Buffer.from(""),
    close: async () => undefined,
  };
  return {
    pages: 0,
    closed: 0,
    async newPage() {
      this.pages++;
      return page;
    },
    async close() {
      this.closed++;
    },
  };
}

/** Renders once in a browser whose page is blank for the first `blank` questions whether it has drawn anything. */
async function lookAtBlank(blank: number) {
  const opened = fakeBrowser();
  const page = await opened.newPage();
  const did: string[] = [];
  page.evaluate = (async (script: string) => (script.includes("checkVisibility") ? blank-- <= 0 : undefined)) as never;
  page.screenshot = (async () => void did.push(blank < 0 ? "drawn" : "blank")) as never;
  const ready = { state: "ready", browser: "Test browser" };
  const browser = {
    statusOnDemand: () => ready,
    getStatus: () => ready,
    onStatus: () => () => undefined,
    launch: async () => opened,
  } as unknown as CheckBrowser;
  const { findings } = await pageRenderer(root, "http://localhost:1/", "/", undefined, { browser })!.render({
    root,
    attempt: 1,
    files: [],
    before: {},
    after: {},
  });
  return { did, findings };
}

/** The real resolver over a launch and a download that the test settles. */
function resolver() {
  const opened = fakeBrowser();
  const launches: Array<{ ok: () => void; fail: () => void }> = [];
  let installed!: () => void;
  const install = new Promise<void>((r) => (installed = r));
  const browser = new ScreenshotBrowser(
    {
      launch: () => new Promise<typeof opened>((ok, fail) => launches.push({ ok: () => ok(opened), fail: () => fail(new Error("not installed")) })),
      install: () => install,
    },
    [{ label: "Test browser" }],
  );
  return { browser, as: browser as unknown as CheckBrowser, opened, launches, installed: () => installed() };
}

const look = (render: ReturnType<typeof pageRenderer>) =>
  checkStep({ root, attempt: 1, files: [], before: {}, after: {}, findings: [], options: render ? { render } : {} } as unknown as Parameters<
    typeof checkStep
  >[0]);
const renderer = (browser: CheckBrowser) => pageRenderer(root, "http://127.0.0.1:1/", "/", undefined, { browser });
const messages = (r: Awaited<ReturnType<typeof look>>) => r.findings.map((f) => f.message);

describe("pageRenderer while the screenshot browser is being resolved", () => {
  it("renders the page once the browser that was being checked is there", async () => {
    const r = resolver();
    const shot = r.browser.launch(); // the step's before shot, which started the resolution
    expect(r.browser.getStatus().state).toBe("checking");
    const step = look(renderer(r.as));
    r.launches[0]!.ok();
    await shot;
    await vi.waitFor(() => expect(r.launches).toHaveLength(2));
    r.launches[1]!.ok();
    const done = await step;
    expect(messages(done)).toEqual([]);
    expect(done.shots).toHaveLength(1);
    expect(r.opened.pages).toBe(1);
  });

  it("resolves the browser itself when nothing has asked for it yet, only where that is allowed", async () => {
    const r = resolver();
    expect(renderer(r.as)).toBeUndefined();
    r.browser.enableOnDemand();
    const step = look(renderer(r.as));
    await vi.waitFor(() => expect(r.launches).toHaveLength(1));
    r.launches[0]!.ok();
    expect((await step).shots).toHaveLength(1);
  });

  it("says the page was not checked when the browser has to be downloaded, and renders the next step after it", async () => {
    const r = resolver();
    const shot = r.browser.launch();
    const step = look(renderer(r.as));
    r.launches[0]!.fail();
    const said = ["The frames could not be rendered: the screenshot browser was still downloading"];
    const first = await step; // the download has not ended
    expect(messages(first)).toEqual(said);
    expect(first.passed).toBe(true);
    // A change made during the download: nothing waits, and it is said too.
    const during = renderer(r.as);
    expect(messages(await look(during))).toEqual(said);
    r.installed();
    await vi.waitFor(() => expect(r.launches).toHaveLength(2));
    r.launches[1]!.ok();
    await shot;
    // The late browser of the look that gave up is closed, not leaked.
    await vi.waitFor(() => expect(r.launches).toHaveLength(3));
    r.launches[2]!.ok();
    await vi.waitFor(() => expect(r.opened.closed).toBe(1));
    const next = look(during);
    await vi.waitFor(() => expect(r.launches).toHaveLength(4));
    r.launches[3]!.ok();
    expect((await next).shots).toHaveLength(1);
  });

  it("does not hold a step for a browser that never starts", async () => {
    vi.useFakeTimers();
    const r = resolver();
    void r.browser.launch();
    const step = look(renderer(r.as));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(messages(await step)).toEqual(["The frames could not be rendered: the screenshot browser was still starting"]);
  });
});

describe("a page that draws late", () => {
  it("is waited for before its picture is taken", async () => {
    expect(await lookAtBlank(3)).toEqual({ did: ["drawn"], findings: [] });
  });

  it("is said to be blank when it stays so", async () => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(Date, "now").mockImplementation(() => (clock += 500));
    let clock = 0;
    const { did, findings } = await lookAtBlank(Infinity);
    vi.restoreAllMocks();
    expect(did).toEqual(["blank"]);
    expect(findings).toEqual([expect.objectContaining({ message: "The page was still blank after 8 s.", blocking: false })]);
  });
});
