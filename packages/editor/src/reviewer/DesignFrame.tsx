/**
 * One page of the design, running. Its code may be a stranger's, so this is the only place that loads it, in a sandbox:
 * it can't open tabs or dialogs, or move this one. `allow-same-origin` gives it its own origin, which built apps need for
 * their addresses and storage. That is safe only because the design never shares an origin with this page: the server
 * gives it a name of its own (cli, reviewer/server.ts), and {@link designAddress} refuses anything else.
 *
 * This page listens to no messages, so nothing the design sends does anything here.
 */
import { useEffect, useState } from "react";
import { useAppLook } from "../frames/facts.js";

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
  if (!src) return null;
  return (
    <iframe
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
