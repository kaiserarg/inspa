// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShareCommands } from "../stores.js";
import { linkPicks, sendToGithub, shareStore } from "./store.js";

const page = (id: string, route: string, name = id) => ({ id, name, route, width: 1280, height: 800 });
const canvas = [page("home", "/"), page("about", "/about"), page("invoices", "/invoices"), page("empty", "/invoices?state=empty"), page("new", "/new")];

describe("the pages a link has", () => {
  it.each([
    ["the same routes", [page("invoices", "/invoices")], ["invoices"], 0],
    ["a state of a page", [page("empty", "/invoices?state=empty")], ["empty"], 0],
    ["a route without its query, told apart by name", [page("empty", "/invoices")], ["empty"], 0],
    ["a page and its state, both without a query", [page("empty", "/invoices"), page("invoices", "/invoices")], ["empty", "invoices"], 0],
    ["files for routes", [page("home", "/index.html"), page("about", "/about.html")], ["home", "about"], 0],
    ["a renamed page", [page("x", "/about", "Old name")], ["about"], 0],
    ["a page that is gone", [page("home", "/"), page("gone", "/gone")], ["home"], 1],
  ])("%s", (_, inLink, chosen, lost) => {
    const got = linkPicks(canvas, inLink);
    expect([[...got.chosen].sort(), got.lost]).toEqual([[...chosen].sort(), lost]);
  });
});

describe("the address of a design on GitHub", () => {
  const url = "https://kaiserarg.github.io/inspa/open.html#acme/shop/pull/12";
  const opts = { pages: [], pullRequest: 12, to: { repo: "acme/shop", visibility: "private" as const } };
  const share = { to: null, problem: null, pr: null, link: { url, version: 1, updatedAt: 1, pages: [{ name: "Home", route: "/" }] } };
  const clipboard = () => {
    let has = "before";
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly of: Record<string, Promise<Blob>>) {}
      },
    );
    const write = async ([item]: [{ of: Record<string, Promise<Blob>> }]) => {
      const blob = await item.of["text/plain"]!;
      has = await new Promise<string>((done) => {
        const r = new FileReader();
        r.onload = () => done(r.result as string);
        r.readAsText(blob);
      });
    };
    vi.stubGlobal("navigator", { clipboard: { write } });
    return () => has;
  };
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["is copied once the design is there", true, true, true, url],
    ["stays out of the clipboard when sending failed", true, true, false, "before"],
    ["stays out of it when the person went on to something else", true, false, true, "before"],
    ["is not copied again by an update", false, true, true, "before"],
  ])("%s", async (_, copy, watched, works, has) => {
    const read = clipboard();
    const sendGithub = async () => {
      if (!works) throw new Error("No room");
      return { share, leftOut: ["Gone"] };
    };
    await sendToGithub({ sendGithub } as unknown as ShareCommands, opts, copy, () => watched);
    expect(read()).toBe(has);
    expect(shareStore.getState()).toMatchObject(works ? { busy: null, error: null, leftOut: ["Gone"] } : { busy: null, error: "No room" });
  });
});
