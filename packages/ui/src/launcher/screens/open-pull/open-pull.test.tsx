// The pull request screen: what it asks before Open, what it does with a download that is not what was confirmed, and
// leaving it. The launcher's routes are a fake `fetch`. The desktop app's smoke script reads and presses it too.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  design: false,
};

function draw(describe: object | (() => object), status = 200, answerReview?: () => Promise<Response>) {
  const calls: Array<{ to: string; body: unknown }> = [];
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ to: `${init?.method} ${path}`, body: JSON.parse(String(init?.body ?? "null")) });
      if (path.endsWith("/review")) {
        const signal = init!.signal!;
        return Promise.race([answerReview!(), new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Error("left"))))]);
      }
      if (path.endsWith("/prepare")) return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) }));
      return new Response(JSON.stringify(typeof describe === "function" ? describe() : describe), { status });
    }),
  );
  const onEdit = vi.fn();
  const onReview = vi.fn((_pull: string, _repo: string, design?: object) => !!design);
  const drawn = render(<OpenPull link={LINK} onReview={onReview} onEdit={onEdit} onClose={vi.fn()} />);
  const line = (step: object, last = false) =>
    act(async () => {
      stream.enqueue(new TextEncoder().encode(`${JSON.stringify(step)}\n`));
      if (last) stream.close();
    });
  const asked = (to: string) => calls.filter((c) => c.to === to);
  const press = async (name: string) => fireEvent.click(await page.findByRole("button", { name }));
  return { asked, onReview, onEdit, line, press, unmount: drawn.unmount };
}
const PREPARE = "POST /api/launcher/pull/prepare";
const REVIEW = "POST /api/launcher/pull/review";
const STOP = "DELETE /api/launcher/clone";

describe("pullOf", () => {
  it("reads the address of a link, and nothing else", () => {
    expect(pullOf("?pull=1&owner=acme&repo=site&pr=12&sha=abc&from=https://x.example")).toEqual({ ...LINK, headSha: "abc" });
    expect(pullOf("?open=/work/shop")).toBeNull();
    expect(pullOf("?pull=0&owner=acme&repo=site&pr=12")).toBeNull();
  });
});

describe("the pull request screen", () => {
  it("downloads only after Edit, pinned to the commit it showed, and opens the folder", async () => {
    const { asked, onEdit, line, press } = draw(PULL);
    await page.findByText("Bolder header");
    await waitFor(() => expect(page.getByRole("button", { name: "Cancel" })).toBe(document.activeElement));
    expect(asked(PREPARE)).toEqual([]);
    await press("Edit");
    expect(asked(PREPARE)[0]!.body).toEqual({ ...LINK, confirmedSha: SHA });
    await line({ phase: "clone", text: "Downloading 42%", percent: 42 });
    expect(page.getByRole("status").textContent).toBe("Downloading 42%");
    expect(page.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("42");
    // What Edit said already is not asked about again.
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: SHA, notes: ["It comes from a fork."] }, true);
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith("/data/pr-12"));
  });

  it("reviews only the built pages when they are there, and offers that first", async () => {
    const design = { url: "http://127.0.0.1:5000/", title: "Calmer checkout" };
    const { asked, onReview, press } = draw({ ...PULL, design: true }, 200, async () => Response.json(design));
    await page.findByText("Bolder header");
    expect(page.getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Review", "Edit"]);
    await waitFor(() => expect(page.getByRole("button", { name: "Cancel" })).toBe(document.activeElement));
    expect(asked(REVIEW)).toEqual([]);
    await press("Review");
    await waitFor(() => expect(onReview).toHaveBeenLastCalledWith("acme/site/pull/12", "acme/site", design));
    expect(asked(REVIEW).map((c) => c.body)).toEqual([LINK]);
    expect(asked(PREPARE)).toEqual([]);
  });

  it("shows the tab that has the design already, and gets nothing", async () => {
    const { asked, onReview, press } = draw({ ...PULL, design: true });
    onReview.mockReturnValue(true);
    await press("Review");
    expect(onReview).toHaveBeenCalledWith("acme/site/pull/12", "acme/site");
    expect(asked(REVIEW)).toEqual([]);
  });

  it("says why a design can't be reviewed, and nothing opens once the screen is left", async () => {
    const why = "GitHub didn't let Inspa get this design.";
    const failed = draw({ ...PULL, design: true }, 200, async () => Response.json({ error: why }, { status: 403 }));
    await failed.press("Review");
    expect((await page.findByRole("alert")).textContent).toBe(why);
    await failed.press("Try again");
    await page.findByText("Bolder header");
    cleanup();

    let answer!: (r: Response) => void;
    const { onReview, press, unmount } = draw({ ...PULL, design: true }, 200, () => new Promise((ok) => (answer = ok)));
    await press("Review");
    expect(page.getByRole("status").textContent).toBe("Getting the design");
    unmount();
    await act(async () => answer(Response.json({ url: "http://127.0.0.1:5000/", title: "x" })));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("stops before it runs a commit that was not the one confirmed", async () => {
    const { onEdit, line, press } = draw(PULL);
    await press("Edit");
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: "b".repeat(40), notes: ["It changed after you confirmed it."] }, true);
    expect((await page.findByRole("alert")).textContent).toContain("It changed");
    await waitFor(() => expect(page.getByRole("button", { name: "Cancel" })).toBe(document.activeElement));
    expect(onEdit).not.toHaveBeenCalled();
    await press("Edit");
    expect(onEdit).toHaveBeenCalledWith("/data/pr-12");
  });

  it("asks about another commit also when the launcher says nothing about it", async () => {
    const { onEdit, line, press } = draw(PULL);
    await press("Edit");
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: "b".repeat(40) }, true);
    expect((await page.findByRole("alert")).textContent).toContain("at commit bbbbbbb, not aaaaaaa");
    expect(onEdit).not.toHaveBeenCalled();
    await press("Edit");
    expect(onEdit).toHaveBeenCalledWith("/data/pr-12");
  });

  it("stops the download when it is left, and opens nothing later", async () => {
    const { asked, onEdit, line, press, unmount } = draw(PULL);
    await press("Edit");
    await line({ phase: "clone", text: "Downloading the project" });
    unmount();
    expect(asked(STOP)[0]!.body).toEqual({ fullName: "acme/site" });
    await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: SHA }, true);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("says why a download failed, and Try again asks GitHub anew", async () => {
    const { asked, line, press } = draw(PULL);
    await press("Edit");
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
    expect(page.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("the desktop app's smoke script on this screen", () => {
  const file = join(dirname(fileURLToPath(import.meta.url)), "../../../../../../apps/desktop/src-tauri/src/smoke_pull.js");
  type Report = (name: string, data: Record<string, unknown>) => Promise<void>;
  type Smoke = (pressOpen: boolean, sleep: () => Promise<void>, report: Report) => Promise<void>;
  const smokePull = new Function(`${readFileSync(file, "utf8")}\nreturn smokePull;`)() as Smoke;
  const run = async (pressOpen: boolean) => {
    const said: Array<[string, Record<string, unknown>]> = [];
    const sleep = () => act(async () => void (await new Promise((r) => setTimeout(r, 1))));
    await smokePull(pressOpen, sleep, async (name, data) => void said.push([name, data]));
    return said;
  };

  it("says what the question says and what has the focus, and presses nothing unasked", async () => {
    const { asked } = draw(PULL);
    const said = await run(false);
    expect(said.map(([name]) => name)).toEqual(["pull-confirm"]);
    expect(said[0]![1]).toMatchObject({
      shown: true,
      title: "Bolder header",
      facts: { "Made by": "eve", Repository: "acme/site", Branch: "bolder", Fork: "No" },
      warning: expect.stringContaining("runs its code on your computer"),
      problem: null,
      focused: "Cancel",
    });
    expect(asked(PREPARE)).toEqual([]);
  });

  it("presses Edit and not Review, and waits for the tab in front", async () => {
    const { asked, onReview, onEdit, line } = draw({ ...PULL, design: true });
    const tab = (src: string) => Object.assign(document.createElement("iframe"), { src });
    const [behind, front] = [tab("about:blank#behind"), tab("about:blank#front")];
    for (const t of [behind, front]) t.dataset.testid = "tab-frame";
    front.dataset.active = "";
    onEdit.mockImplementation(() => document.body.append(front));
    document.body.append(behind);
    try {
      const running = run(true);
      await waitFor(() => expect(asked(PREPARE)).toHaveLength(1));
      await line({ phase: "done", text: "Ready", path: "/data/pr-12", sha: SHA }, true);
      const said = await running;
      expect(said.slice(1)).toEqual([
        ["editor", { href: "about:blank#front", inTab: true }],
        ["done", {}],
      ]);
      expect(onEdit).toHaveBeenCalledWith("/data/pr-12");
      expect(onReview).not.toHaveBeenCalled();
    } finally {
      behind.remove();
      front.remove();
    }
  });

  it("says the problem, and doesn't take Try again for the way in", async () => {
    const { asked } = draw({ ...PULL, checked: false, notice: "Here is why.", problem: "unreachable" });
    const said = await run(true);
    expect(said).toHaveLength(1);
    expect(said[0]![1]).toMatchObject({ shown: false, problem: "Here is why." });
    expect(asked(PREPARE)).toEqual([]);
  });
});
