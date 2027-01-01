/** Fix with AI for a project that doesn't start (packages/cli/src/launcher/routes/fix.ts), followed while mounted. */
import { toast } from "@inspa/editor/settings";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LauncherApi } from "./api.js";
import { useLauncher } from "./context.js";

export interface FixView {
  status: "none" | "running" | "done" | "failed";
  text: string;
  files: string[];
}

export interface StartFix {
  view: FixView | null;
  start(reason: string, lines: readonly string[]): void;
  stop(): void;
}

const FIX_API = "/api/launcher/fix";
const POLL_MS = 500;
const NONE: FixView = { status: "none", text: "", files: [] };

/** The project opens at once, so what was changed in its files is said beside it. */
function sayDone(api: LauncherApi, path: string, view: FixView) {
  if (view.status !== "done" || !view.files.length) return;
  const files = view.files.length > 2 ? `${view.files.length} files` : view.files.join(" and ");
  const undo = () =>
    void api.post<{ ok: boolean }>(`${FIX_API}/undo`, { path }).then(
      (r) => toast(r.ok ? `Put back ${files}` : `Couldn't put back every file: one was changed again`),
      () => toast("Couldn't undo the fix"),
    );
  toast(`AI fixed the start by changing ${files}`, { undo, ms: 20_000 });
}

/** `onDone`: a fix that was running has ended well. */
export function useStartFix(path: string, onDone?: () => void): StartFix {
  const { api, settle } = useLauncher();
  const [view, setView] = useState<FixView | null>(null);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const live = useRef(true);
  const done = useRef(onDone);
  done.current = onDone;

  const take = useCallback(
    (next: FixView) => {
      if (!live.current) return;
      const was = running.current;
      running.current = next.status === "running";
      setView(next);
      if (running.current)
        timer.current = setTimeout(() => {
          api.get<FixView>(`${FIX_API}?path=${encodeURIComponent(path)}`).then(take, (e: Error) => take({ status: "failed", text: e.message, files: [] }));
        }, POLL_MS);
      else if (was && next.status === "done") {
        sayDone(api, path, next);
        done.current?.();
      }
    },
    [api, path],
  );

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      clearTimeout(timer.current);
      if (!running.current) return;
      running.current = false;
      // Cancelled: its changes go. One that has just ended well stays, and is said.
      settle(api.post<FixView>(`${FIX_API}/cancel`, { path }).then((v) => sayDone(api, path, v)));
    };
  }, [api, path, settle]);

  const ask = useCallback(
    (action: "start" | "cancel", body: object = {}) => {
      clearTimeout(timer.current);
      api.post<FixView>(`${FIX_API}/${action}`, { path, ...body }).then(take, (e: Error) => take({ status: "failed", text: e.message, files: [] }));
    },
    [api, path, take],
  );
  return {
    view,
    start: (reason, lines) => {
      running.current = true;
      setView({ ...NONE, status: "running", text: "Working out what went wrong" });
      ask("start", { reason, log: lines.slice(-120).join("\n").slice(-12_000) });
    },
    stop: () => ask("cancel"),
  };
}
