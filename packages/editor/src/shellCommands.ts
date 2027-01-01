/**
 * The shell's commands in the composer's `/` list (master doc › E14 SY-1, E10 CM-3b): Settings, Home, History, Undo,
 * Redo, Create PR, Share, Keyboard shortcuts, Hide chrome. Only the palette registry is touched
 * (composer/commands.ts `registerCommand`); a command whose host command is missing is left out, so there is never a
 * row that does nothing.
 */
import { shownKeys } from "./singleKeys.js";
import { useEffect } from "react";
import { SHOW_LINKS } from "./alpha.js";
import { keyText } from "./keyText.js";
import { toast } from "./surfaces/toasts.js";
import { registerCommand } from "./composer/commands.js";
import type { SessionStore } from "./session.js";
import type { EditorCommands } from "./stores.js";
import type { ViewStore } from "./view.js";

export function useShellCommands(view: ViewStore, session: SessionStore, commands: EditorCommands): void {
  useEffect(() => {
    const v = () => view.getState();
    const list = [
      { name: "settings", description: "preferences and connections", key: "⌘,", run: () => v().openSheet("settings") },
      { name: "home", description: "your projects and designs", key: "⌘⇧H", run: () => v().openSheet("home") },
      { name: "history", description: "every change you've made", key: "⇧H", run: () => v().openHistory() },
      { name: "shortcuts", description: "all shortcuts", key: "?", run: () => v().openSheet("shortcuts") },
      { name: "help", description: "how things work, and reporting a problem", run: () => v().openSheet("help") },
      { name: "hide-chrome", description: "hide or show all panels", key: "⌘\\", run: () => v().toggleChrome() },
      ...(SHOW_LINKS ? [{ name: "connectors", description: "show or hide the arrows between pages", key: "⇧C", run: () => v().toggleConnectors() }] : []),
      { name: "minimap", description: "the map of the canvas", key: "M", run: () => v().toggleMinimap() },
      ...(commands.designs ? [{ name: "designs", description: "the designs of this project", run: () => v().open("designs") }] : []),
      ...(commands.undo ? [{ name: "undo", description: "the last step", key: "⌘Z", run: () => commands.undo!() }] : []),
      ...(commands.redo ? [{ name: "redo", description: "the step you undid", key: "⌘⇧Z", run: () => commands.redo!() }] : []),
      ...(commands.exports
        ? [{ name: "export", description: "a picture, the changes or the code", run: () => v().depth !== "draft" && v().open("export") }]
        : []),
      ...(commands.share ? [{ name: "share", description: "a link anyone can open", run: () => v().depth !== "draft" && v().open("share") }] : []),
      ...(commands.designs
        ? [
            {
              name: "put-in-app",
              description: "your changes in your own files",
              run: () => {
                const d = session.getState().designs;
                if (view.getState().depth !== "draft" && d?.designs.some((x) => x.slug === d.open && x.changes > 0)) v().openSheet("put-in");
              },
            },
          ]
        : []),
      ...(commands.loadHandoff
        ? [
            {
              name: "create-pr",
              description: "your changes as a pull request",
              key: "⌘⇧↵",
              // A draft has no pull request: it is made real first.
              run: () => view.getState().depth !== "draft" && session.getState().handoff.ready > 0 && v().openSheet("handoff"),
            },
          ]
        : []),
    ];
    const off = list.map(registerCommand);
    return () => off.forEach((f) => f());
  }, [view, session, commands]);
}

const WELCOME_KEY = "inspa.editor.welcomed";

/** First run (C01): once per browser, one toast that says where to start. Never again after it. */
export function useFirstRun(): void {
  useEffect(() => {
    try {
      if (localStorage.getItem(WELCOME_KEY)) return;
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      return;
    }
    const more = shownKeys("?") ? ", or ? to see all shortcuts" : "";
    toast(keyText(`Welcome to Inspa. Press ⌘K to describe a change${more}`));
  }, []);
}
