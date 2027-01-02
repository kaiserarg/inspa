/**
 * One page of the design, running. Its code may be a stranger's, so this is the only place that loads it, in a sandbox:
 * it can't open tabs or dialogs, or move this one. `allow-same-origin` gives it its own origin, which built apps need for
 * their addresses and storage. That is safe only because the design never shares an origin with this page: the server
 * gives it a name of its own (cli, reviewer/server.ts), and {@link designAddress} refuses anything else.
 *
 * The only messages of it that are heard are answers about where the parts of its page are, for the pins of comments
 * (comments/pageTalk.ts). They place a pin and do nothing else.
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppLook } from "../frames/facts.js";
import { talkTo } from "./comments/pageTalk.js";
import { CommentsContext } from "./comments/store.js";

const SANDBOX = "allow-scripts allow-same-origin allow-forms";
/** A page whose pictures never finish loading is shown after this all the same. */
const SHOW_AFTER_MS = 4000;

/** `url` when it is on another host than this page; undefined when its code would run as this page's own. */
export function designAddress(url: string, here: Pick<Location, "hostname" | "href"> = location): string | undefined {
  if (!URL.canParse(url, here.href)) return undefined;
  const to = new URL(url, here.href);
  return /^https?:$/.test(to.protocol) && to.hostname !== here.hostname ? to.href : undefined;
}

export function DesignFrame({ id, name, url, w, h }: { id: string; name: string; url: string; w: number; h: number }) {
  const { colorScheme } = useAppLook(id);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  const src = designAddress(url);
  const frame = useRef<HTMLIFrameElement>(null);
  const comments = useContext(CommentsContext);
  // Before the page in it starts, which says so once.
  useLayoutEffect(() => {
    if (!comments || !frame.current) return;
    const talk = talkTo(frame.current, { onHome: (at) => comments.setHome(id, at), onSeen: (seen) => comments.setSeen(id, seen) });
    comments.talks.set(id, talk);
    return () => {
      talk.close();
      comments.talks.delete(id);
      comments.forget(id);
    };
  }, [comments, id]);
  if (!src) return null;
  return (
    <iframe
      ref={frame}
      className="ed-app"
      src={src}
      title={name}
      sandbox={SANDBOX}
      referrerPolicy="no-referrer"
      width={w}
      height={h}
      style={{ colorScheme }}
      data-loaded={shown ? "" : undefined}
      data-testid="reviewer-page"
      onLoad={() => setShown(true)}
    />
  );
}
