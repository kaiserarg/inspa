// A stand-in for Inspa Cloud (its server is the inspa-cloud repo), for the specs about sharing and context, and the
// cli's tests of both: a sign-in that waits for `allowed`, one link with one comment, the context kept there, and what it
// was sent.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** What Inspa Cloud was asked, and a stand-in for its answers. */
export interface FakeCloud {
  url: string;
  close: () => void;
  allowed: boolean;
  off: boolean;
  token: string;
  /** Every request it got, `GET /api/me`. */
  asked: string[];
  blobs: Map<string, Buffer>;
  versions: Array<Record<string, unknown>>;
  published: Array<Record<string, unknown>>;
  comments: Array<Record<string, unknown>>;
  changed: Array<Record<string, unknown>>;
  /** What the link says its pages are; a server may say nothing. */
  pages?: unknown;
  /** What people are asked to look at. Undefined: a server that doesn't keep it, and says nothing. */
  about?: string;
  /** The link's comments, when a test needs other than the one; marking one done then changes it. */
  thread?: Array<Record<string, unknown>>;
  /** What is kept of a project's context, by its name. */
  context: Map<string, Record<string, unknown> & { sha: string; size: number }>;
}

export const LINK = "abcdefgh234567abcdef";

export async function startFakeCloud(): Promise<FakeCloud> {
  const cloud = {
    allowed: false,
    off: false,
    token: `t-${Date.now()}`,
    asked: [],
    blobs: new Map(),
    versions: [],
    published: [],
    comments: [],
    changed: [],
    context: new Map(),
  } as unknown as FakeCloud;
  const detail = () => ({
    id: LINK,
    url: `${cloud.url}/p/${LINK}`,
    project: (cloud.versions[0]?.project as string | undefined) ?? "shop",
    title: "Shop",
    about: cloud.about,
    password: false,
    comments: true,
    expiresAt: null,
    off: cloud.off,
    pages: cloud.pages,
    history: true,
    version: cloud.published.length,
    createdAt: 1,
    updatedAt: 1,
    views: 0,
    openComments: cloud.thread ? cloud.thread.filter((c) => !c.parent && !c.resolved).length : 1,
    good: 1,
    changes: 0,
    versions: cloud.published.map((p, i) => ({ number: i + 1, bytes: 1, note: p.note ?? null, at: 1, current: i === cloud.published.length - 1 })).reverse(),
    verdicts: [{ name: "Theo", good: true, version: 1, at: 1 }],
    thread: cloud.thread ?? [
      {
        id: "c1",
        version: 1,
        parent: null,
        author: "Ana",
        body: "Bigger",
        page: "/invoices",
        place: { el: "h1", x: 0, y: 0, what: "Shop" },
        resolved: false,
        at: 1,
      },
    ],
  });
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const send = (status: number, body?: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(body === undefined ? "" : JSON.stringify(body));
    const at = `${req.method} ${req.url!.split("?")[0]}`;
    cloud.asked.push(at);
    if (at.startsWith("PUT /api/blobs/")) {
      cloud.blobs.set(at.slice("PUT /api/blobs/".length), raw);
      return send(204);
    }
    const body = raw.length ? (JSON.parse(raw.toString()) as Record<string, unknown>) : {};
    if (at === "POST /api/cli/login/start")
      return send(201, { code: "c", url: `${cloud.url}/allow`, expiresAt: new Date(Date.now() + 60_000).toISOString(), interval: 1 });
    if (at === "POST /api/cli/login/poll")
      return cloud.allowed
        ? send(200, { status: "approved", secret: cloud.token, token: { id: "1", name: "x" }, user: { id: "1", name: "Bo", email: "bo@inspa.invalid" } })
        : send(200, { status: "pending" });
    if (req.headers.authorization !== `Bearer ${cloud.token}`) return send(401, { message: "Sign in." });
    if (at === "GET /api/me") return send(200, { user: {}, filesOrigin: "https://files.invalid" });
    if (at === "POST /api/versions") {
      cloud.versions.push(body);
      return send(201, { missing: (body.files as Array<{ sha: string }>).map((f) => f.sha).filter((s) => !cloud.blobs.has(s)) });
    }
    if (at.endsWith("/publish")) {
      cloud.published.push(body);
      // One that keeps it leaves it as it is when an update says nothing.
      if (cloud.about !== undefined && typeof body.about === "string") cloud.about = body.about;
      return send(201, detail());
    }
    if (at === `PATCH /api/shares/${LINK}`) {
      cloud.changed.push(body);
      if (cloud.about !== undefined && typeof body.about === "string") cloud.about = body.about;
      if (typeof body.off === "boolean") cloud.off = body.off;
    }
    const marked = cloud.thread?.find((c) => at === `PATCH /api/shares/${LINK}/comments/${c.id}`);
    if (marked) marked.resolved = body.resolved;
    const asked = new URL(req.url!, "http://cloud").searchParams.get("project");
    // Of a project only; a link seeded without one is every project's.
    const ofAsked = (kept: unknown) => !kept || !asked || kept === asked;
    const named = new URL(req.url!, "http://cloud").searchParams.get("name") ?? "";
    if (at === "GET /api/context/file") return res.writeHead(200).end(cloud.blobs.get(cloud.context.get(named)!.sha));
    if (at === "DELETE /api/context" && ofAsked(cloud.context.get(named)?.project)) {
      cloud.context.delete(named);
      cloud.context.delete(`${named}.frames.jpg`);
      return send(204);
    }
    if (at === "POST /api/context") {
      const { project, name, sha, size, title, kind } = body as Record<string, string> & { size: number; sha: string };
      cloud.context.set(name!, { project, name, sha, size, title, kind, at: Date.now() });
      return send(201, { missing: !cloud.blobs.has(sha) });
    }
    if (at === "GET /api/context") {
      const items = [...cloud.context.values()].filter((i) => ofAsked(i.project));
      const MB = 1024 * 1024;
      return send(200, { items, used: items.reduce((n, i) => n + i.size, 0), limits: { file: 25 * MB, project: 100 * MB, items: 200 } });
    }
    if (at === "GET /api/shares") return send(200, { shares: cloud.published.length && ofAsked(cloud.versions[0]?.project) ? [detail()] : [] });
    if (at === `POST /api/shares/${LINK}/comments`) cloud.comments.push(body);
    if (at.startsWith("GET /api/shares/zz")) return send(404, { message: "This link is gone." });
    return send(200, detail());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  cloud.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cloud.close = () => server.close();
  return cloud;
}
