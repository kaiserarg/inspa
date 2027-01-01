/** A message in Prototype mode that is about the app: nothing was changed, and one press switches the chat and does it. */
import { useState } from "react";
import { compose } from "../composer/compose.js";
import { addToApp, useAskInApp } from "./adding.js";
import { prototypes, usePrototypes } from "./prototypes.js";

export function SwitchToApp({ slug, what, text, onStay }: { slug: string; what: "add" | "change"; text: string; onStay?: () => void }) {
  const title = usePrototypes((s) => s.list.find((p) => p.slug === slug)?.doc.title);
  const ask = useAskInApp();
  const [gone, setGone] = useState(false);
  if (gone || !title || (what === "change" && !ask)) return null;
  const done = () => {
    setGone(true);
    onStay?.();
  };
  return (
    <div className="ed-ask" role="group" aria-label="Switch to App" data-testid="switch-to-app">
      <b>This chat is in Prototype mode</b>
      <p>{what === "add" ? `Switch to App to put ${title} in your app.` : "Changes here don't touch your app. Switch to App to change it."}</p>
      <div className="pt-acts">
        <button
          type="button"
          className="ip-kit-btn ip-kit-btn--primary"
          data-testid="switch-to-app-go"
          onClick={() => {
            done();
            compose({ where: "app" });
            if (what === "add") addToApp(slug);
            else ask!(text);
          }}
        >
          Switch to App
        </button>
        <button type="button" className="ip-kit-btn" data-testid="switch-to-app-stay" onClick={done}>
          Stay in Prototype
        </button>
      </div>
    </div>
  );
}

/** "Add it to my app", said in Prototype mode: what was said, and the way to it. It is sent to no one. */
export function AskedToAdd({ chat }: { chat: string | null }) {
  const asked = usePrototypes((s) => (s.asked && s.asked.chat === chat ? s.asked : null));
  if (!asked) return null;
  return (
    <article className="ed-entry" data-testid="asked-to-add">
      <div className="ed-you">{asked.text}</div>
      <SwitchToApp slug={asked.slug} what="add" text={asked.text} onStay={() => prototypes.setState({ asked: null })} />
    </article>
  );
}
