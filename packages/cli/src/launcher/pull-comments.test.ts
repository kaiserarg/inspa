/** Comments of reviewer mode on a pull request: what GitHub gets, what is made of what it has, and that nothing goes twice. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { OutgoingComments, PinDraft, PinnedComments } from "@inspa/protocol";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { draftsFile } from "../reviewer/drafts.js";
import { commentBody, pullComments, remarkOf, verdictBody } from "./pull-comments.js";
import { type GithubDeps, parsePullLink } from "./pull-request.js";

const dir = mkdtempSync(path.join(tmpdir(), "inspa-pull-comments-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const link = { ...parsePullLink({ owner: "acme", repo: "site", pr: 7 }), pr: 7 };
const HEAD = "a".repeat(40);
const place = { page: "Cart", src: "app/cart.html", part: { steps: "main:1/button:2", tag: "button", text: "Pay now" }, x: 0.5, y: 0.25 };
const draft = (n: number, more: Partial<PinDraft> = {}): PinDraft => ({ id: `draft-000${n}`, place, version: 2, text: `Words ${n}`, ...more });
const row = (id: number, body: string, login = "bo") => ({
  id,
  body,
  html_url: `https://github.com/acme/site/pull/7#issuecomment-${id}`,
  created_at: `2026-12-01T10:00:${String(id % 60).padStart(2, "0")}Z`,
  user: { login },
});

interface Posted {
  at: string;
  body: Record<string, unknown>;
}
/** A GitHub that keeps what it is given. `meet` decides about one thing it is asked to take. */
class Github {
  comments: ReturnType<typeof row>[] = [];
  reviews: ReturnType<typeof row>[] = [];
  posted: Posted[] = [];
  asked: string[] = [];
  token: string | null = "t";
  login = "ana";
  /** The pull request's newest commit; null: it doesn't say. */
  head: string | null = HEAD;
  visibility = "private";
  /** The lists can't be read. */
  blind = false;
  meet: (p: Posted) => "ok" | "lost after" | "lost before" | Response = () => "ok";
  deps = (): GithubDeps => ({ api: "https://api.example", token: this.token, fetch: this.fetch as unknown as typeof fetch });
  private fetch = async (address: string, init: RequestInit): Promise<Response> => {
    const url = new URL(address);
    const at = url.pathname.replace("/repos/acme/site", "") || "/";
    this.asked.push(at);
    if (init.method === "POST") {
      const p = { at, body: JSON.parse(String(init.body)) as Record<string, unknown> };
      const met = this.meet(p);
      if (met instanceof Response) return met;
      if (met === "lost before") throw new Error("reset");
      const list = at.endsWith("/reviews") ? this.reviews : this.comments;
      const made = row(this.posted.push(p), String(p.body.body), this.login);
      list.push(made);
      if (met === "lost after") throw new Error("reset");
      return Response.json(made, { status: 201 });
    }
    if (at === "/user") return Response.json({ login: this.login });
    if (at === "/") return Response.json({ visibility: this.visibility });
    if (at === "/pulls/7") return this.head ? Response.json({ head: { sha: this.head } }) : new Response("{}", { status: 502 });
    if (this.blind) return new Response("{}", { status: 502 });
    const list = at.endsWith("/reviews") ? this.reviews : this.comments;
    const [n, per] = [Number(url.searchParams.get("page")), Number(url.searchParams.get("per_page"))];
    const last = Math.ceil(list.length / per);
    const more =
      n < last
        ? { link: `<https://api.example/x?per_page=${per}&page=${n + 1}>; rel="next", <https://api.example/x?per_page=${per}&page=${last}>; rel="last"` }
        : {};
    return Response.json(list.slice((n - 1) * per, n * per), { headers: more });
  };
}

let hub: Github;
let folder: string;
let isNewer = false;
let version = 2;
let head: string | null = HEAD;
beforeEach(() => {
  hub = new Github();
  folder = mkdtempSync(path.join(dir, "s-"));
  [isNewer, version, head] = [false, 2, HEAD];
});
const open = (more: object = {}) => {
  const c = pullComments({
    link,
    github: hub.deps,
    shown: () => ({ version, head }),
    newer: async () => isNewer,
    signIn: async () => ({ body: {} }),
    folder,
    listedMs: 0,
    ...more,
  });
  const look = () => c.acts.outgoing!({}) as Promise<OutgoingComments>;
  return {
    read: () => c.read() as Promise<PinnedComments>,
    act: async (name: string, body: unknown) => c.acts[name]!(body),
    look,
    send: async () => c.acts.send!({ digest: (await look()).digest }),
  };
};

describe("a comment on GitHub", () => {
  it("says to people where it belongs, and is the same comment when it is read again", () => {
    const text = "Make <Button> & `<b>` calmer, &lt; here\n\n<!-- not hidden";
    const body = commentBody(draft(1, { text, place: { ...place, at: "/cart/2" } }));
    const [hidden, shown] = [body.slice(0, body.indexOf("\n")), body.slice(body.indexOf("\n") + 1)];
    expect(hidden).toMatch(/^<!-- inspa-review \{[^<>]*\} -->$/);
    expect(hidden.slice(4, -3)).not.toContain("--");
    expect(shown).toBe(
      "On `Cart`, at `/cart/2`, button `Pay now` (version 2 of the design)\n\nMake &lt;Button> & `<b>` calmer, &amp;lt; here\n\n&lt;!-- not hidden",
    );
    expect(remarkOf(row(1, body.replaceAll("\n", "\r\n")), "comment")).toEqual({
      id: "comment-1",
      author: "bo",
      text,
      at: "2026-12-01T10:00:01Z",
      url: "https://github.com/acme/site/pull/7#issuecomment-1",
      version: 2,
      place: { ...place, at: "/cart/2" },
    });
  });
  it("calls nobody and links nothing with what the design's page says", () => {
    const body = commentBody(draft(1, { place: { ...place, page: "a`b @team\n--> <img src=x>", part: { ...place.part, text: "#12 @ana ` <b>" } } }));
    expect(body.split("\n")[1]).toBe("On `a'b @team --> <img src=x>`, button `#12 @ana ' <b>` (version 2 of the design)");
    expect(body.indexOf("-->")).toBe(body.indexOf("\n") - 3);
  });
  it.each([
    ["any other", "Nice"],
    ["a place later in it", `x\n${commentBody(draft(1))}`],
    ["a way that is none", commentBody(draft(1)).replace("main:1/button:2", "main > script")],
    ["a point outside of its part", commentBody(draft(1)).replace('"x":0.5', '"x":50')],
    ["no JSON", "<!-- inspa-review {nope} -->\nx"],
    ["neither a place nor a verdict", '<!-- inspa-review {"id":"12345678","v":1} -->\nx'],
  ])("is no pin: %s", (_what, body) => expect(remarkOf(row(1, body), "comment")).toBeUndefined());
  it("is cleaned and cut when it is a stranger's", () => {
    const body = commentBody(draft(1, { place: { ...place, page: "Ca\u202ert" } })) + `\u202e<script>${"x".repeat(9000)}`;
    const r = remarkOf({ ...row(1, body, "<b>"), html_url: "javascript:alert(1)" }, "comment")!;
    expect([r.author, r.url, r.place!.page]).toEqual(["b", "", "Ca rt"]);
    expect(r.text).toMatch(/^Words 1<script>x+…$/);
    expect(r.text.length).toBeLessThanOrEqual(4000);
  });
});

describe("drafts", () => {
  it("are kept on the computer for this pull request, and can be changed and removed", async () => {
    await open().act("draft", draft(1));
    await open().act("draft", draft(2));
    await open().act("draft", draft(1, { text: "Other words" }));
    await open().act("remove", { id: "draft-0002" });
    await open().act("verdict", { is: "good" });
    expect(await open().read()).toMatchObject({
      repo: "acme/site",
      number: 7,
      signedIn: true,
      drafts: [draft(1, { text: "Other words" })],
      verdict: { is: "good" },
    });
    if (process.platform !== "win32") expect(statSync(draftsFile(folder, "ACME/site", 7)).mode & 0o777).toBe(0o600);
    expect(hub.posted).toEqual([]);
    // What they thought of this version says nothing about the next one.
    version = 3;
    expect((await open().read()).verdict).toBeNull();
  });
  it.each([
    [{ ...draft(1), text: " " }],
    [{ ...draft(1), text: "x".repeat(4001) }],
    [{ ...draft(1), id: "../../x" }],
    [{ ...draft(1), place: { ...place, x: 2 } }],
    [null],
  ])("are refused when they aren't any (%#)", async (body) => {
    await expect(open().act("draft", body)).rejects.toHaveProperty("status", 400);
  });
  it("in a damaged file are put aside, not written over", async () => {
    await open().act("draft", draft(1));
    const file = draftsFile(folder, "acme/site", 7);
    writeFileSync(file, '{"drafts": [{"text": "precious');
    expect((await open().read()).drafts).toEqual([]);
    expect(readFileSync(`${file}.old`, "utf8")).toContain("precious");
    expect(readdirSync(path.dirname(file))).toHaveLength(1);
  });
});

describe("what is on the pull request", () => {
  it("is the comments with a place and the verdicts, from both lists, and the newest of many", async () => {
    hub.comments = Array.from({ length: 530 }, (_, i) => row(i + 1, i === 529 ? commentBody(draft(1)) : "Nice"));
    hub.reviews = [row(900, verdictBody({ id: "verdict-1", is: "changes", version: 1 }), "theo")];
    const got = await open().read();
    expect(got.remarks.map((r) => [r.id, r.author, r.verdict, !!r.place])).toEqual([
      ["review-900", "theo", "changes", false],
      ["comment-530", "bo", undefined, true],
    ]);
    // Of six pages, the first and the newest two.
    expect(hub.asked.filter((a) => a.endsWith("/comments"))).toHaveLength(3);
  });
  it("is read without a sign-in too, not all the time, and stays while GitHub is away", async () => {
    let now = 1_000_000;
    hub.token = null;
    hub.comments = [row(1, commentBody(draft(1)))];
    const c = open({ now: () => now });
    expect(await c.read()).toMatchObject({ signedIn: false, remarks: [{ id: "comment-1" }] });
    const asked = hub.asked.length;
    await c.read();
    expect(hub.asked).toHaveLength(asked);
    hub.blind = true;
    now += 400_000;
    expect(await c.read()).toMatchObject({ remarks: [{ id: "comment-1" }], error: expect.stringContaining("Couldn't load") });
  });
});

describe("sending", () => {
  it("first says everything that goes, and sends only that", async () => {
    hub.visibility = "public";
    const c = open();
    await c.act("draft", draft(1));
    await c.act("verdict", { is: "changes" });
    const out = await c.look();
    expect(out).toMatchObject({
      repo: "acme/site",
      as: "ana",
      visibility: "public",
      comments: [{ where: "Cart, button “Pay now” (version 2 of the design)", text: "Words 1" }],
      verdict: { is: "changes", text: "Needs changes: version 2 of the design", how: "review", commit: HEAD },
    });
    await c.act("draft", draft(1, { text: "Changed in another window" }));
    await expect(c.act("send", { digest: out.digest })).rejects.toThrow(/Something changed/);
    await expect(c.act("send", {})).rejects.toThrow(/Something changed/);
    expect(hub.posted).toEqual([]);

    await c.send();
    expect(hub.posted).toEqual([
      { at: "/issues/7/comments", body: { body: commentBody(draft(1, { text: "Changed in another window" })) } },
      { at: "/pulls/7/reviews", body: { event: "REQUEST_CHANGES", commit_id: HEAD, body: expect.stringMatching(/\nNeeds changes: version 2 of the design$/) } },
    ]);
    const after = await c.read();
    expect([after.drafts, after.verdict, after.remarks.map((r) => r.author)]).toEqual([[], null, ["ana", "ana"]]);
    await expect(c.look()).rejects.toThrow(/nothing to send/);
    // Another window that still had it.
    await expect(c.act("draft", draft(1))).rejects.toThrow(/sent already/);
  });

  it("approves the commit the design was made from, and no other", async () => {
    const c = open();
    await c.act("verdict", { is: "good" });
    await c.send();
    expect(hub.posted).toEqual([{ at: "/pulls/7/reviews", body: { event: "APPROVE", commit_id: HEAD, body: expect.stringContaining("Looks good") } }]);
  });

  const other = "c".repeat(40);
  it.each([
    ["somebody pushed since", "changed", () => (hub.head = other)],
    ["the design doesn't say", "unknown", () => (head = null)],
    ["GitHub doesn't say", "unknown", () => (hub.head = null)],
    ["there is a newer version", "newer", () => (isNewer = true)],
  ])("is no review of code they haven't seen: %s", async (_what, why, before) => {
    before();
    for (const is of ["good", "changes"]) {
      const c = open();
      await c.act("verdict", { is });
      expect((await c.look()).verdict).toMatchObject({ is, how: "comment", why });
      await c.send();
    }
    expect(hub.posted.map((p) => [p.at, Object.keys(p.body)])).toEqual([
      ["/issues/7/comments", ["body"]],
      ["/issues/7/comments", ["body"]],
    ]);
  });

  it("sends nothing when somebody pushes between the look and the press", async () => {
    const c = open();
    await c.act("draft", draft(1));
    await c.act("verdict", { is: "good" });
    const { digest } = await c.look();
    hub.head = other;
    await expect(c.act("send", { digest })).rejects.toThrow(/Something changed/);
    expect(hub.posted).toEqual([]);
  });

  it("makes the verdict a comment when GitHub allows no review, or when they saw an older version", async () => {
    const c = open();
    await c.act("verdict", { is: "good" });
    hub.meet = (p) => (p.at.endsWith("/reviews") ? Response.json({ message: "Can not approve your own pull request" }, { status: 422 }) : "ok");
    await c.send();
    expect(hub.posted.map((p) => p.at)).toEqual(["/issues/7/comments"]);
    isNewer = true;
    hub.meet = () => "ok";
    await c.act("verdict", { is: "good" });
    expect((await c.look()).verdict).toMatchObject({ how: "comment" });
    await c.send();
    expect(hub.posted.map((p) => p.at)).toEqual(["/issues/7/comments", "/issues/7/comments"]);
    expect(hub.posted.every((p) => !("event" in p.body))).toBe(true);
  });

  it.each(["lost after", "lost before"] as const)("sends nothing twice and leaves nothing out after a connection that was %s GitHub took it", async (how) => {
    const c = open();
    for (const n of [1, 2, 3]) await c.act("draft", draft(n));
    await c.act("verdict", { is: "good" });
    for (const lost of ["Words 2", "Looks good"]) {
      hub.meet = (p) => (String(p.body.body).includes(lost) ? how : "ok");
      await expect(c.send()).rejects.toThrow(/connection to GitHub was lost/);
    }
    // Inspa was closed in between. What may be there can't be changed.
    const again = open();
    await expect(again.act("verdict", { is: "changes" })).rejects.toThrow(/on GitHub already/);
    hub.meet = () => "ok";
    await again.send();
    expect([...hub.comments, ...hub.reviews].map((r) => r.body.split("\n").at(-1))).toEqual([
      "Words 1",
      "Words 2",
      "Words 3",
      "Looks good: version 2 of the design",
    ]);
  });

  it("sends nothing while it can't know what arrived", async () => {
    const c = open();
    await c.act("draft", draft(1));
    hub.meet = () => "lost after";
    await expect(c.send()).rejects.toThrow(/lost/);
    await expect(c.act("draft", draft(1, { text: "Other" }))).rejects.toThrow(/on GitHub already/);
    hub.meet = () => "ok";
    hub.blind = true;
    await expect(c.send()).rejects.toThrow(/nothing was sent/);
    expect(hub.comments).toHaveLength(1);
    hub.blind = false;
    await c.send();
    expect(hub.comments).toHaveLength(1);
    expect((await c.read()).drafts).toEqual([]);
  });

  it("knows what arrived when it sees it there, and leaves the rest", async () => {
    const c = open();
    for (const n of [1, 2]) await c.act("draft", draft(n));
    hub.meet = () => "lost after";
    await expect(c.send()).rejects.toThrow(/lost/);
    expect((await c.read()).drafts).toEqual([draft(2)]);
    hub.meet = () => "lost before";
    await expect(c.send()).rejects.toThrow(/lost/);
    expect((await c.read()).drafts).toEqual([{ ...draft(2), tried: true }]);
    hub.meet = () => "ok";
    await c.send();
    expect(hub.comments.map((r) => r.body.split("\n").at(-1))).toEqual(["Words 1", "Words 2"]);
  });

  it("happens once when two windows press at the same time, and nothing is changed meanwhile", async () => {
    const [a, b] = [open(), open()];
    await a.act("draft", draft(1));
    const { digest } = await a.look();
    const both = Promise.allSettled([a.act("send", { digest }), b.act("send", { digest })]);
    await expect(b.act("draft", draft(2))).rejects.toThrow(/being sent/);
    expect((await both).map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(hub.comments).toHaveLength(1);
  });

  it.each([
    [() => new Response("{}", { status: 401 }), 401, /Sign in again/],
    [() => new Response("{}", { status: 403 }), 403, /doesn't let ana comment/],
    [() => new Response('{"message":"You have exceeded a secondary rate limit"}', { status: 403 }), 429, /slow down/],
    [() => new Response("{}", { status: 422 }), 502, /didn't take this comment/],
  ])("keeps a comment that GitHub refused, to change or send again (%#)", async (answer, status, why) => {
    const c = open();
    await c.act("draft", draft(1));
    hub.meet = answer;
    await expect(c.send()).rejects.toMatchObject({ status, message: expect.stringMatching(why) });
    expect((await c.read()).drafts).toEqual([draft(1)]);
    await c.act("draft", draft(1, { text: "Other" }));
  });

  it("needs a sign-in", async () => {
    hub.token = null;
    const c = open();
    await c.act("draft", draft(1));
    await expect(c.look()).rejects.toMatchObject({ status: 401 });
  });
});
