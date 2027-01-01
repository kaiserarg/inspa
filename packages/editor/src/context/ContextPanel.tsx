/** Context in the left panel: what the agent should know while it builds, in every design of the project. */
import { useRef, useState } from "react";
import { PanelHeader } from "../panels/PanelHeader.js";
import { Dialog } from "../settings/Dialog.js";
import { useCommands } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import type { ContextCommands, ContextItem } from "./context.js";
import { mayLeave, type Leave } from "./unsaved.js";
import { ContextPiece, ContextView } from "./ContextView.js";
import { mentionContext, useContextList } from "./editorContext.js";

export function ContextPanel() {
  const { context } = useCommands();
  return context ? <Panel cmd={context} /> : null;
}

function Panel({ cmd }: { cmd: ContextCommands }) {
  const list = useContextList();
  const [shown, setShown] = useState<{ item: ContextItem; edit: boolean } | null>(null);
  const leave = useRef<Leave | null>(null);
  const close = () => setShown(null);
  const mention = (i: ContextItem) => {
    close();
    mentionContext(i);
  };
  return (
    <>
      <PanelHeader title="Context" {...(list.items.length ? { count: list.items.length } : {})} />
      <ContextView cmd={cmd} list={list} tell={toast} onMention={mention} onOpen={(item, edit) => setShown({ item, edit })} />
      {shown && (
        <Dialog label={shown.item.title} top={90} width={640} testId="context-dialog" onClose={() => void mayLeave(leave).then((ok) => ok && close())}>
          <ContextPiece
            key={shown.item.name}
            cmd={cmd}
            item={shown.item}
            editing={shown.edit}
            leave={leave}
            onEdit={(edit) => setShown({ ...shown, edit })}
            onSaved={close}
            onClose={close}
            close="Close"
          >
            <button type="button" className="st-btn" onClick={() => mention(shown.item)}>
              Mention in chat
            </button>
          </ContextPiece>
        </Dialog>
      )}
    </>
  );
}
