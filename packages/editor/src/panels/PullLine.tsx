/** "Pull request 12 has newer changes", with Get them: quiet, above Chat's messages and in Create PR. */
import { useEffect } from "react";
import { useCommands, useDoc, useSession, useViewApi } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { checkPull, getPull, pullNews, usePullNews } from "./pull-store.js";
import { useReviews } from "./review-store.js";
import "./pull.css";

const list = (all: string[]) => {
  const names = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more pages`] : all;
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
};

/** `onNew`: a button for a new pull request where this one can't take the changes. */
export function PullLine({ onNew, onGot }: { onNew?: () => void; onGot?: () => void }) {
  const { pull: cmd } = useCommands();
  const frames = useDoc((s) => s.frames);
  const { pull, getting, clash, failed } = usePullNews((s) => s);
  if (!cmd || !pull || pull.state === "current") return null;
  const name = `Pull request ${pull.number}`;
  const over = pull.state === "merged" || pull.state === "closed";
  const stuck = pull.state === "apart" || (!over && !!clash);
  const says = over
    ? `${name} was ${pull.state}. Your changes need a new one.`
    : clash
      ? `${name} and this design changed the same lines on ${list(clash.map((p) => frames.find((f) => f.route === p)?.name ?? (p.startsWith("/") ? p : p.split("/").at(-1)!)))}. Nothing was changed.`
      : stuck
        ? `${name} has newer changes that don't fit this design.`
        : `${name} has newer changes.`;
  const get = async () => {
    if (!(await getPull(cmd))) return;
    toast(`This design has the newer changes of pull request ${pull.number}`);
    onGot?.();
  };
  return (
    <div className="ed-pull" data-testid="pull-news" data-state={clash && !over ? "clash" : pull.state} role="status">
      <p>
        {says}
        {failed && <span className="ed-pull-failed">{failed}</span>}
      </p>
      {over || stuck ? (
        onNew && (
          <button type="button" className="ip-kit-btn ip-kit-btn--sm" onClick={onNew} data-testid="pull-new">
            Make a new one
          </button>
        )
      ) : (
        <button type="button" className="ip-kit-btn ip-kit-btn--sm" disabled={getting} onClick={() => void get()} data-testid="pull-get">
          {getting ? "Getting them…" : "Get them"}
        </button>
      )}
    </div>
  );
}

/** The line in Chat. It asks when the design opens, and after a send that didn't work. */
export function ChatPullLine() {
  const { pull: cmd } = useCommands();
  const view = useViewApi();
  const design = useSession((s) => s.designs?.open ?? "");
  const notSent = useReviews((s) => s.failed);
  const over = usePullNews((s) => s.pull?.state === "merged" || s.pull?.state === "closed");
  const unsent = usePullNews((s) => !!s.pull?.unsent);
  useEffect(() => {
    if (cmd) void checkPull(cmd);
  }, [cmd, design, notSent]);
  // With nothing to send, a pull request that is over needs no word.
  if (over && !unsent) return null;
  return (
    <PullLine
      onNew={() => {
        pullNews.setState({ instead: true });
        view.getState().openSheet("handoff");
      }}
    />
  );
}
