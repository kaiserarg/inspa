/**
 * Putting a prototype in the app, or one screen of it: `addToApp(slug, step?)` from anywhere, and one press is all of it.
 * An app that switches its pages in its own code can't take a page from Inspa, so there the agent is asked, in the chat.
 */
import { useEffect, useRef } from "react";
import type { ComposerCommands } from "../composer/Composer.js";
import { compose } from "../composer/compose.js";
import { why } from "../designs/model.js";
import { namedAgent } from "../history/turns.js";
import { can } from "../people/roles.js";
import { useRole } from "../people/useRole.js";
import { useCommands, useDocApi, useSessionApi } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { useShow } from "./lookAt.js";
import { prototypes, usePrototypes, type Prototype } from "./prototypes.js";

export const addToApp = (slug: string, step?: string): void => {
  if (!prototypes.getState().adding) prototypes.setState({ adding: { slug, ...(step ? { step } : {}) } });
};

export const useAdding = (slug: string): boolean => usePrototypes((s) => s.adding?.slug === slug);

/** Sends a message in App mode, about `page` when there is one, and leaves the message box there. Undefined when this person can't. */
export function useAskInApp(page?: { id: string; name: string }): ((text: string) => void) | undefined {
  const { prompt } = useCommands() as ReturnType<typeof useCommands> & ComposerCommands;
  const may = can(useRole(), "prompt");
  if (!prompt || !may) return undefined;
  return (text) => {
    compose({ where: "app" });
    void prompt({ text, target: { frameId: page?.id ?? null, name: page?.name ?? "" }, mode: "auto", agent: "claude", mentions: [], images: [] });
  };
}

/** What the agent is asked in an app Inspa can't add a page to. */
export function askToAdd({ slug, doc }: Pick<Prototype, "slug" | "doc">, stepId?: string): string {
  const one = doc.steps.find((s) => s.id === stepId && s.screen);
  const others = doc.steps.some((s) => s.screen && s.screen !== one?.screen);
  const dirs = one && others ? [one.screen!] : [...new Set([slug, ...doc.steps.flatMap((s) => s.screen ?? [])])];
  return [
    `Add ${one && others ? one.name : doc.title} to my app, from the prototype in ${dirs.map((d) => `inspa/drafts/${d}/`).join(" and ")}.`,
    ...(one && others ? [] : doc.pretend.map((p) => `- Leave for a developer, in a comment: ${p.what}`)),
    `Then delete ${dirs.map((d) => `inspa/drafts/${d}/`).join(" and ")}.`,
  ].join("\n");
}

/** Does what `addToApp` asks for. Mounted once. */
export function useAddToApp(): void {
  const adding = usePrototypes((s) => s.adding);
  const { prototypes: cmd } = useCommands();
  const docs = useDocApi();
  const session = useSessionApi();
  const show = useShow();
  const ask = useAskInApp();
  const busy = useRef<object | null>(null);
  useEffect(() => {
    if (!adding || busy.current === adding) return;
    busy.current = adding;
    const { slug, step } = adding;
    const run = async () => {
      const proto = prototypes.getState().list.find((p) => p.slug === slug);
      if (!proto || !cmd) return;
      if (proto.takes && proto.takes.length > 1 && !proto.picked) return void toast("Pick one of its versions first");
      const name = proto.doc.steps.find((s) => s.id === step)?.name ?? proto.doc.title;
      try {
        const { pages, parts } = await cmd.add(slug, step);
        const left = parts.filter((p) => p.problem).length;
        toast(left ? `${name} is in your app. ${left === 1 ? "1 part" : `${left} parts`} couldn't be added, see the chat` : `${name} is in your app`);
        const look = () => {
          const page = docs.getState().frames.find((f) => f.route === pages[0]?.route && !f.id.startsWith("proto:"));
          if (page) show([page]);
          return !!page || !pages.length;
        };
        if (look()) return;
        const off = docs.subscribe(() => look() && off());
      } catch (e) {
        if ((e as { reason?: string }).reason === "by-hand" && ask) {
          ask(askToAdd(proto, step));
          toast(`${namedAgent(session.getState().facts.agent, "start")} is adding this one. See the chat`);
        } else toast(why(e, "Couldn't add it"));
      }
    };
    void run().finally(() => {
      busy.current = null;
      prototypes.setState({ adding: null });
    });
  }, [adding]);
}
