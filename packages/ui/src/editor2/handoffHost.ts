/**
 * Create PR (editor sheets/HandoffSheet.tsx) over the daemon: `/api/session/handoff` makes the pull request and says how
 * far it is, `/api/designs` knows which designs change the same page, and `/api/static/handoff` sends an HTML/CSS
 * project. None of it writes the project's files.
 */
import type { DesignValue, EditorCommands, HandoffPages } from "@inspa/editor";
import { stepsInApp, type DesignSchema, type HandoffStatus, type ProjectChecksStatus, type PublishReply, type PullNews } from "@inspa/protocol";
import type { InspaApi } from "../api.js";
import type { Infer } from "../api/infer.js";
import { stepTitle } from "../History.js";
import { saved } from "./hostInspector.js";

type Keys =
  | "loadHandoff"
  | "handoffStatus"
  | "handoffPages"
  | "pull"
  | "handoffOverlap"
  | "sendHandoff"
  | "connectGithub"
  | "publishProject"
  | "sendToEngineers"
  | "designValues"
  | "projectChecks"
  | "setProjectChecks"
  | "runProjectChecks"
  | "cancelProjectChecks"
  | "useToken";
type Design = Infer<typeof DesignSchema>;

/** `Text: "Invoices" → "All invoices"` is a change and what it is now; any other sentence is the change. */
export function changeRow(title: string): { label: string; value?: string } {
  const m = /^([^:→]{1,40}): (\S.*)$/s.exec(title);
  if (!m) return { label: title };
  const now = m[2]!.split(" → ").pop()!;
  return { label: m[1]!, value: /^"(.+)"$/s.exec(now)?.[1] ?? now };
}

/** The first design besides the open one that changes one of `routes` and is still on its way. */
export function overlapOf(designs: readonly Design[], open: string | null, routes: readonly string[]): { design: string; route: string } | null {
  for (const d of designs) {
    if (d.slug === open || d.status === "shipped" || d.status === "closed") continue;
    const route = d.changedPages.find((p) => routes.includes(p));
    if (route) return { design: d.name, route };
  }
  return null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`.trim());
  return body;
}

export function handoffCommands(api: InspaApi): Pick<EditorCommands, Keys> {
  if (!api.getSession || !api.sessionHandoff) return {};
  return {
    loadHandoff: async () => {
      const [session, fixed] = await Promise.all([api.getSession!(), api.getStaticHandoff?.().catch(() => undefined)]);
      const inIt = new Set(session?.changes ?? stepsInApp(session?.steps ?? [], session?.cur ?? 0));
      const steps = (session?.steps ?? []).filter((s) => inIt.has(s.n));
      return {
        name: session?.name || "Your changes",
        changes: steps.map((s) => ({ ...changeRow(stepTitle(s, { filePaths: false })), n: s.n })),
        routes: steps.flatMap((s) => (s.route ? [s.route.split(/[?#]/)[0]!] : [])),
        ...(fixed?.static ? { engineers: { repo: fixed.engineersRepo ?? "" } } : {}),
      };
    },
    handoffStatus: () => call<HandoffStatus>("/api/session/handoff"),
    handoffPages: ({ leave, rest }) => {
      const query = new URLSearchParams();
      // An empty list is said too: every page ticked is not "as last time".
      if (leave) for (const r of leave.length ? leave : [""]) query.append("leave", r);
      if (rest) query.set("rest", "1");
      return call<HandoffPages>(`/api/session/handoff/pages${query.size ? `?${query}` : ""}`);
    },
    pull: {
      check: () => call<PullNews>("/api/session/pull"),
      get: async () => {
        await saved();
        const res = await fetch("/api/session/pull/get", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
        const body = (await res.json().catch(() => ({}))) as { error?: string; reason?: string; pages?: string[]; files?: string[] };
        if (res.ok) return {};
        // Files changed by hand are a conflict too, but not with the pull request: those come without pages.
        if (body.reason === "conflict" && body.pages) return { clash: body.pages.length ? body.pages : (body.files ?? []) };
        throw new Error(body.error ?? "Couldn't get the newer changes");
      },
    },
    handoffOverlap: async (routes) => {
      const { designs, open } = await call<{ designs: Design[]; open: string | null }>("/api/designs");
      return overlapOf(designs, open, routes);
    },
    sendHandoff: async ({ title, notes, pictures, draft, shareLink, pullRequest, push, onPurpose, leave, rest }) => {
      await api.sessionHandoff!({
        title,
        ...(notes ? { notes } : {}),
        pictures,
        draft,
        ...(shareLink ? { shareLink } : {}),
        ...(pullRequest ? { pullRequest } : {}),
        ...(push ? { push } : {}),
        ...(onPurpose ? { onPurpose } : {}),
        ...(leave ? { leave } : {}),
        ...(rest ? { rest } : {}),
      });
    },
    projectChecks: () => call<ProjectChecksStatus>("/api/session/handoff/checks"),
    setProjectChecks: async (on) => {
      await call("/api/session/handoff/checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) });
    },
    runProjectChecks: async () => {
      await saved();
      await call("/api/session/handoff/checks/run", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    },
    cancelProjectChecks: async () => {
      await call("/api/session/handoff/checks/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    },
    designValues: async () => (await call<{ values: DesignValue[] }>("/api/session/handoff/values")).values,
    // The design system's own one-click fix: one step, with one Undo.
    useToken: async ({ file, line, value, token }) => {
      await saved();
      const fix = { kind: "snap", items: [{ file, line, value, token }] };
      const done = await call<{ stale: number }>("/api/system/fix", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fix),
      });
      if (done.stale) throw new Error("That line changed in the meantime, so it was left as it is.");
    },
    connectGithub: async () => {
      await call("/api/session/handoff/connect", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    },
    publishProject: async (req) => {
      await saved();
      return call<PublishReply>("/api/designs/publish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
    },
    ...(api.sendStaticHandoff ? { sendToEngineers: (req) => api.sendStaticHandoff!(req) } : {}),
  };
}
