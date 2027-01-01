// The pull request screen: what it asks before Open, what it does with a download that is not what was confirmed, and
// leaving it. The launcher's routes are a fake `fetch`.
import { act, cleanup, fireEvent, render, screen as page, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenPull, pullOf, type PullDescription } from "./index.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SHA = "a".repeat(40);
const LINK = { owner: "acme", repo: "site", pr: "12" };
const PULL: PullDescription = {
  fullName: "acme/site",
  pr: 12,
  title: "Bolder header",
  author: "eve",
  fork: false,
  headRepo: "acme/site",
  branch: "bolder",
  headSha: SHA,
  state: "open",
  moved: false,
  canPush: true,
  checked: true,
};

function draw(describe: object | (() => object), status = 200) {
  const calls: Array<{ to: string; body: unknown }> = [];
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ to: `${init?.method} ${path}`, body: JSON.parse(String(init?.body ?? "null")) });
      if (path.endsWith("/prepare")) return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) }));
      return new Response(JSON.stringify(typeof describe === "function" ? describe() : describe), { status });
    }),
  );
  const onOpen = vi.fn();
  const drawn = render(<OpenPull link={LINK} onOpen={onOpen} onClose={vi.fn()} />);
  const line = (step: object, last = false) =>
    act(async () => {
      stream.enqueue(new TextEncoder().encode(`${JSON.stringify(step)}\n`));
      if (last) stream.close();
    });
  const asked = (to: string) => calls.filter((c) => c.to === to);
  const press = async (name: string) => fireEvent.click(await page.findByRole("button", { name }));
  return { asked, onOpen, line, press, unmount: drawn.unmount };
}
const PREPARE = "POST /api/launcher/pull/prepare";
const STOP = "DELETE /api/launcher/clone";

describe("pullOf", () => {
  it("reads the address of a link, and nothing else", () => {
    expect(pullOf("?pull=1&owner=acme&repo=site&pr=12&sha=abc&from=https://x.example")).toEqual({ ...LINK, headSha: "abc" });
    expect(pullOf("?open=/work/shop")).toBeNull();
    expect(pullOf("?pull=0&owner=acme&repo=site&pr=12")).toBeNull();
  });
});

describe("the pull request screen", () => {
  it("downloads only after Open, pinned to the commit it showed, and opens the folder", async () => {
    const { asked, onOpen, line, press } = draw(PULL);
    await page.findByText("Bolder header");
    await waitFor(() => expect(page.getByRole("button", { name: "Cancel" })).toBe(document.activeElement));
    expect(asked(PREPARE)).toEqual([]);
    await press("Open");
    expect(asked(PREPARE)[0]!.body).toEqual({ ...LINK, confirmedSha: SHA });
    await line({ phase: "clone", text: "Downloading 42%", percent: 42 });
    expect(page.getByRole("status").textContent).toBe("Downloading 42%");
    expect(page.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("42");
    // What Open said already is not asked about again.
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: SHA, notes: ["It comes from a fork."] }, true);
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("/data/pr-12"));
  });

  it("stops before it runs a commit that was not the one confirmed", async () => {
    const { onOpen, line, press } = draw(PULL);
    await press("Open");
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: "b".repeat(40), notes: ["It changed after you confirmed it."] }, true);
    expect((await page.findByRole("alert")).textContent).toContain("It changed");
    await waitFor(() => expect(page.getByRole("button", { name: "Cancel" })).toBe(document.activeElement));
    expect(onOpen).not.toHaveBeenCalled();
    await press("Open");
    expect(onOpen).toHaveBeenCalledWith("/data/pr-12");
  });

  it("asks about another commit also when the launcher says nothing about it", async () => {
    const { onOpen, line, press } = draw(PULL);
    await press("Open");
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: "b".repeat(40) }, true);
    expect((await page.findByRole("alert")).textContent).toContain("at commit bbbbbbb, not aaaaaaa");
    expect(onOpen).not.toHaveBeenCalled();
    await press("Open");
    expect(onOpen).toHaveBeenCalledWith("/data/pr-12");
  });

  it("stops the download when it is left, and opens nothing later", async () => {
    const { asked, onOpen, line, press, unmount } = draw(PULL);
    await press("Open");
    await line({ phase: "clone", text: "Downloading the project" });
    unmount();
    expect(asked(STOP)[0]!.body).toEqual({ fullName: "acme/site" });
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: SHA }, true);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("says why a download failed, and Try again asks GitHub anew", async () => {
    const { asked, line, press } = draw(PULL);
    await press("Open");
    await line({ phase: "failed", text: "x", message: "GitHub no longer has this branch." }, true);
    expect((await page.findByRole("alert")).textContent).toBe("GitHub no longer has this branch.");
    await press("Try again");
    await page.findByText("Bolder header");
    expect(asked(PREPARE)).toHaveLength(1);
  });

  it.each([
    ["sign-in", ["Sign in to GitHub", "Close"]],
    ["no-access", ["Sign in to GitHub", "Close"]],
    ["gone", ["Close"]],
    ["unreachable", ["Close", "Try again"]],
  ] as const)("when GitHub shows nothing (%s) it can't be opened, and offers what helps", async (problem, buttons) => {
    draw({ ...PULL, checked: false, title: null, author: null, notice: "Here is why.", problem });
    expect((await page.findByRole("alert")).textContent).toBe("Here is why.");
    expect(page.getAllByRole("button").map((b) => b.textContent)).toEqual(buttons);
  });

  it("says what is wrong with an address the launcher refuses", async () => {
    draw({ error: "That link does not name a GitHub repository Inspa can open." }, 400);
    expect((await page.findByRole("alert")).textContent).toBe("That link does not name a GitHub repository Inspa can open.");
    expect(page.queryByRole("button", { name: "Open" })).toBeNull();
  });
});
