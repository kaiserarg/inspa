/** A project's context, from Home: what every design's agent reads. The editor has the same in its left panel. */
import { CloseIcon, type ContextItem, ContextPiece, ContextView, Dialog, type Leave, mayLeave, useContextOf } from "@inspa/editor/settings";
import { useMemo, useRef, useState } from "react";
import { contextCommands } from "../editor2/contextHost.js";
import type { HomeProject } from "./projects.js";

export function ProjectContext({ project, onClose }: { project: HomeProject; onClose: () => void }) {
  const cmd = useMemo(() => contextCommands({ folder: project.path }), [project.path]);
  const list = useContextOf(cmd);
  const [shown, setShown] = useState<{ item: ContextItem; edit: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const leave = useRef<Leave | null>(null);
  const back = () => setShown(null);
  const go = (where: () => void) => void mayLeave(leave).then((ok) => ok && where());
  return (
    <Dialog label={`Context for ${project.name}`} top={90} width={640} testId="project-context" onClose={() => go(() => (shown ? back() : onClose()))}>
      <div className="hm-cx-head">
        <h2>{shown ? shown.item.title : `Context for ${project.name}`}</h2>
        <button type="button" className="st-ib" aria-label="Close" title="Close" onClick={() => go(onClose)}>
          <CloseIcon />
        </button>
      </div>
      {shown ? (
        <ContextPiece
          key={shown.item.name}
          cmd={cmd}
          item={shown.item}
          titled
          editing={shown.edit}
          leave={leave}
          onEdit={(edit) => setShown({ ...shown, edit })}
          onSaved={back}
          onClose={back}
          close="Back"
        />
      ) : (
        <>
          <p className="st-muted" role="status">
            {said || "Your agent references this context when it generates designs in this project."}
          </p>
          <ContextView cmd={cmd} list={list} tell={setSaid} leave={leave} onOpen={(item, edit) => setShown({ item, edit })} />
        </>
      )}
    </Dialog>
  );
}
