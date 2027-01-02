/**
 * Where the editor's sheets mount (SF-1): one at a time, from the view store's `sheet`. Closing gives focus back to
 * whatever opened it at once (Esc is never delayed) while the sheet fades out.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { HandoffSheet } from "./HandoffSheet.js";
import { Compare } from "../designs/Compare.js";
import { NewDesign } from "../designs/NewDesign.js";
import { MakePrototype } from "../drafts/MakePrototype.js";
import { OpenPatch } from "../designs/OpenPatch.js";
import { PutIn } from "../designs/PutIn.js";
import { ImageSheet } from "../export/ImageSheet.js";
import { PreviewUrlSheet, RouteSheet } from "../import/StartSheets.js";
import { ShortcutsSheet } from "./ShortcutsSheet.js";
import { HelpDialog } from "../help/HelpDialog.js";
import { showHintsAgain } from "../hints/hints.js";
import { ExtrasDialog } from "../extras/ExtrasDialog.js";
import { AgentsDialog } from "../settings/AgentsDialog.js";
import { SettingsDialog } from "../settings/SettingsDialog.js";
import { createSetupApi } from "../settings/setupApi.js";
import { useCommands, useSession, useView, useViewApi } from "../stores.js";
import { usePresence } from "./Sheet.js";

export function Sheets() {
  // V3-10: History lives in the right slot (`Inspector`), never as a modal Sheet covering the canvas.
  const sheet = useView((s) => s.sheet);
  const view = useViewApi();
  const opener = useRef<HTMLElement | null>(null);
  const { shown, closing } = usePresence(sheet);

  /** The last element outside a sheet that had focus: the opener, read before the sheet takes focus. */
  const lastFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && !t.closest(".e-sheet, .v-pr")) lastFocus.current = t;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  useEffect(() => {
    if (sheet) {
      if (!opener.current) {
        const a = lastFocus.current;
        // Opened from the gear's menu, which closes as the sheet opens: focus goes back to the gear.
        opener.current = a && a.isConnected && !a.closest(".ed-pop") ? a : document.querySelector<HTMLElement>('[data-testid="rail-settings"]');
      }
      return;
    }
    const back = opener.current;
    opener.current = null;
    if (back && back.isConnected) back.focus();
  }, [sheet]);

  // Home is a page of its own (packages/ui/src/launcher), so asking for it leaves the canvas.
  const { home, updates } = useCommands();
  useEffect(() => {
    if (sheet !== "home") return;
    view.getState().openSheet(null);
    home?.();
  }, [sheet, home, view]);

  const section = useView((s) => s.settingsSection);
  const project = useSession((s) => s.project);
  const facts = useSession((s) => s.facts);
  const setup = useMemo(() => createSetupApi(), []);
  const close = useCallback(() => {
    view.getState().openSheet(null);
    view.getState().setSettingsSection("general"); // the next Settings starts from the top
  }, [view]);
  // These come and go at once: the browser's own dialog.
  if (sheet === "settings" && (section === "agents" || section === "connections")) return <AgentsDialog api={setup} project={project} onClose={close} />;
  if (sheet === "settings" && section === "extras") return <ExtrasDialog onClose={close} />;
  if (sheet === "settings")
    return (
      <SettingsDialog
        api={setup}
        onClose={close}
        onAgents={() => view.getState().setSettingsSection("agents")}
        onExtras={() => view.getState().setSettingsSection("extras")}
        {...(updates ? { onUpdates: updates } : {})}
      />
    );
  if (sheet === "help")
    return (
      <HelpDialog
        key={section}
        api={setup}
        onClose={close}
        report={section === "report"}
        stack={[facts.framework, facts.styling].filter(Boolean).join(", ")}
        onShortcuts={() => view.getState().openSheet("shortcuts")}
        onShowHints={() => {
          showHintsAgain();
          close();
        }}
      />
    );
  if (shown === "shortcuts") return <ShortcutsSheet onClose={close} closing={closing} />;
  if (shown === "handoff") return <HandoffSheet onClose={close} closing={closing} />;
  if (shown === "new-design") return <NewDesign onClose={close} closing={closing} />;
  if (shown === "new-prototype") return <MakePrototype onClose={close} closing={closing} />;
  if (shown === "put-in") return <PutIn onClose={close} closing={closing} />;
  if (shown === "open-patch") return <OpenPatch onClose={close} closing={closing} />;
  if (shown === "image") return <ImageSheet onClose={close} closing={closing} />;
  if (sheet === "compare") return <Compare onClose={close} />;
  if (shown === "route") return <RouteSheet onClose={close} closing={closing} />;
  if (shown === "preview") return <PreviewUrlSheet onClose={close} closing={closing} />;
  return null;
}
