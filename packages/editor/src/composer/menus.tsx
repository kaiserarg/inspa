/**
 * The composer's menus (master doc › E10 Composer, "CM-3 Input menus"): the @ list above the box, and the model and
 * mode menus over their buttons. Presentational: the composer owns which is open and what a pick does.
 */
import { useEffect, useState } from "react";
import type { Effort } from "@inspa/protocol";
import { Seg } from "../inspector/Seg.js";
import { ComposerPop } from "./ComposerPop.js";
import { PERMISSION_LABEL, PERMISSION_MODES, WHERE_LABEL, type PermissionMode, type Where } from "./store.js";
import { usedAccount, useAccounts } from "../settings/Accounts.js";
import type { AgentAccount, SetupApi } from "../settings/setupApi.js";
import { EFFORT_HINT, EFFORT_LABEL, type ModelPicker } from "./models.js";
import type { Engines } from "../extras/extrasApi.js";
import { putInUse } from "./engines.js";
import { KIND_LABEL, type Mention, type MentionKind } from "./mentions.js";

const noBlur = (e: React.MouseEvent) => e.preventDefault();

export function MentionMenu({
  rows,
  kind,
  active,
  onPick,
}: {
  rows: readonly Mention[];
  kind: MentionKind | null;
  active: number;
  onPick: (m: Mention) => void;
}) {
  return (
    <div className="v-menu v-cmenu ed-cmenu" role="listbox" id="composer-mentions" aria-label="Mention" data-testid="composer-mention-menu">
      {kind && (
        <div className="v-gh">
          <span className="v-cfilter">@{kind}:</span>
        </div>
      )}
      {rows.length === 0 && <div className="v-mnote">No matches</div>}
      {rows.map((m, i) => (
        <div
          key={`${m.kind}:${m.id}`}
          id={`composer-mention-${i}`}
          role="option"
          aria-selected={i === active}
          className={`v-li${i === active ? " v-li--on" : ""}`}
          data-testid={`composer-mention-${m.kind}-${m.id}`}
          onMouseDown={noBlur}
          onClick={() => onPick(m)}
        >
          {m.kind === "component" ? <span className="v-glyph">◇</span> : null}
          <span>{m.label}</span>
          <span className="v-kind">{KIND_LABEL[m.kind]}</span>
        </div>
      ))}
    </div>
  );
}

const ACCOUNT_NOTE: Record<AgentAccount["state"], string> = {
  ready: "",
  "signed-out": "Sign in",
  waiting: "Signing in",
  missing: "Get it",
  getting: "Getting it",
  unknown: "Check it",
  "no-key": "Add a key",
};

/** How many models a search shows. */
const MODELS_SHOWN = 12;

/** Which AI runs messages, on which model, and how much it thinks. One that isn't ready opens signing in. */
export function AgentMenu({
  root,
  onClose,
  setup,
  spend,
  onSwitched,
  picker,
  onSignIn,
}: {
  root: HTMLElement | null;
  onClose: () => void;
  setup: SetupApi;
  spend?: { today: number; cap?: number };
  onSwitched?: () => void;
  picker: ModelPicker;
  /** `more`: to add another AI. */
  onSignIn: (more?: true) => void;
}) {
  const { all, failed, act } = useAccounts(setup);
  const used = usedAccount(all)?.id;
  const shown = all?.filter((a) => a.state !== "no-key" || a.inUse);
  const more = !!all && !!shown && all.length > shown.length;
  const { models, reload, pickModel, pickEffort } = picker;
  // On opening, and when another agent is put in use from here.
  useEffect(reload, [reload, used]);
  const [find, setFind] = useState("");
  const every = models.all;
  const long = every.some((m) => m.pick) && every.some((m) => !m.pick);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const offered = !long
    ? every
    : words.length
      ? every.filter((m) => words.every((w) => `${m.name ?? ""} ${m.id}`.toLowerCase().includes(w))).slice(0, MODELS_SHOWN)
      : every.filter((m) => m.pick || m.id === models.current);
  return (
    <ComposerPop root={root} opener="composer-agent" label="Model" testId="composer-agent-menu" onClose={onClose} className="ed-cmenu--agent">
      <div className="v-gh">AI</div>
      {all ? null : <div className="v-mnote">{failed ?? "Checking…"}</div>}
      <div role="menu" aria-label="AI">
        {shown?.map((a) => (
          <button
            key={a.id}
            type="button"
            role="menuitemradio"
            aria-checked={a.inUse}
            className={`v-li${a.inUse ? " v-li--on" : ""}`}
            data-testid={`composer-agent-${a.id}`}
            onMouseDown={noBlur}
            onClick={() => (a.state !== "ready" ? onSignIn() : a.inUse ? undefined : void act("use", a.id).then(onSwitched))}
          >
            <span>{a.name}</span>
            <span className="v-kind">{a.inUse && a.state === "ready" ? "In use" : ACCOUNT_NOTE[a.state]}</span>
            {a.inUse && <Tick />}
          </button>
        ))}
        {more ? (
          <button type="button" role="menuitem" className="v-li" data-testid="composer-agent-more" onMouseDown={noBlur} onClick={() => onSignIn(true)}>
            <span>Use another AI…</span>
          </button>
        ) : null}
      </div>
      {all && failed ? (
        <div className="v-mnote" role="alert">
          {failed}
        </div>
      ) : null}
      {every.length > 1 && (
        <>
          <div className="v-sep" role="separator" />
          <div className="v-gh">Model</div>
          {long && (
            <input
              className="ed-model-find"
              aria-label="Find a model"
              placeholder={`Find one of ${every.length} models`}
              value={find}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") e.stopPropagation();
              }}
            />
          )}
          {offered.length === 0 && <div className="v-mnote">No matching models</div>}
          <div role="menu" aria-label="Model">
            {offered.map((m) => (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={m.id === models.current}
                className={`v-li${m.id === models.current ? " v-li--on" : ""}`}
                data-testid={`composer-model-${m.id}`}
                onMouseDown={noBlur}
                onClick={() => pickModel(m.id)}
              >
                <span>{m.name}</span>
                {m.hint && <span className="v-kind">{m.hint}</span>}
                {m.id === models.current && <Tick />}
              </button>
            ))}
          </div>
          {models.updating && (
            <div className="v-mnote" role="status" data-testid="composer-models-updating">
              Getting the newest models…
            </div>
          )}
        </>
      )}
      {models.efforts.length > 0 && (
        <>
          <div className="v-sep" role="separator" />
          <div className="v-gh">
            Thinking
            {models.effort && <span className="r">{EFFORT_HINT[models.effort]}</span>}
          </div>
          <Seg
            label="Thinking"
            className="ed-effort-seg"
            options={models.efforts.map((e) => ({ id: e, label: EFFORT_LABEL[e] }))}
            value={models.effort}
            onChange={pickEffort}
            testId="composer-effort"
          />
        </>
      )}
      {spend && (
        <div className="v-mnote v-spend" data-testid="composer-spend">
          {spend.cap ? `${money(spend.today)} of ${money(spend.cap)} today` : `${money(spend.today)} today`}
        </div>
      )}
    </ComposerPop>
  );
}

const STEPS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];
/** Five bars, filled up to `effort`. */
export function EffortBars({ effort }: { effort: Effort | null }) {
  const filled = effort ? STEPS.indexOf(effort) : -1;
  return (
    <svg className="ed-bars" viewBox="0 0 16 16" aria-hidden="true">
      {STEPS.map((e, i) => (
        <rect key={e} x={1 + i * 3} y={10 - i * 2} width="2" height={4 + i * 2} rx="1" data-on={i <= filled || undefined} />
      ))}
    </svg>
  );
}

/** Beside the one in use, as in every menu that picks one of a set. */
const Tick = () => (
  <svg className="v-tick" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
);

const money = (n: number) => `$${n.toFixed(2)}`;

/** Something named in the message, with a cross to take it out. */
export function MentionChip({ m, onRemove }: { m: Mention; onRemove: () => void }) {
  if (m.kind === "context")
    return <FileChip testId={`composer-chip-context-${m.id}`} name={m.label} title={`${m.label}, saved to context`} onRemove={onRemove} />;
  return (
    <span className="v-chip2 ed-xfade" data-testid={`composer-chip-${m.kind}-${m.id}`} title={`${KIND_LABEL[m.kind]} ${m.label}`}>
      <span className="ed-chip-name">@{m.label}</span>
      <ChipX label={m.label} onRemove={onRemove} />
    </span>
  );
}

/** A file or picture that goes with the message. */
export function FileChip({
  name,
  label = name,
  title = name,
  src,
  status,
  testId,
  onRemove,
}: {
  name: string;
  /** What it reads, when that isn't its name. */
  label?: string;
  title?: string;
  /** A picture's own small one. */
  src?: string;
  status?: string;
  testId: string;
  onRemove?: () => void;
}) {
  return (
    <span className="v-chip2 ed-fchip ed-xfade" data-testid={testId} data-status={status} title={title}>
      {src ? (
        <img src={src} alt="" width={16} height={16} />
      ) : (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.5 2.5h4.5l3 3v8h-7.5zM9 2.5v3h3" />
        </svg>
      )}
      <span className="ed-chip-name">{label}</span>
      {onRemove && <ChipX label={name} onRemove={onRemove} />}
    </span>
  );
}

export const ChipX = ({ label, onRemove }: { label: string; onRemove: () => void }) => (
  <button type="button" className="ed-chip-x" aria-label={`Remove ${label}`} onMouseDown={noBlur} onClick={onRemove}>
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  </button>
);

const MODE_HINT: Record<PermissionMode, string> = {
  ask: "Shows each change first",
  visual: "Changes looks and layout, not logic",
  auto: "Edits without asking",
};
const AUTO_KEY = "inspa.editor.autoOk";
const autoAllowed = () => {
  try {
    return localStorage.getItem(AUTO_KEY) === "1";
  } catch {
    return false;
  }
};

/** What the agent may do without asking. Auto asks once (amber), then remembers on this computer. */
function ModeRows({ mode, onPick }: { mode: PermissionMode; onPick: (m: PermissionMode) => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <div className="v-sep" role="separator" />
      <div className="v-gh">Permissions</div>
      <div role="menu" aria-label="Permissions">
        {PERMISSION_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="menuitemradio"
            aria-checked={m === mode}
            className={`v-li${m === mode ? " v-li--on" : ""}`}
            data-testid={`composer-mode-${m}`}
            onMouseDown={noBlur}
            onClick={() => (m === "auto" && !autoAllowed() ? setAsking(true) : onPick(m))}
          >
            <span>{PERMISSION_LABEL[m]}</span>
            <span className="v-kind">{MODE_HINT[m]}</span>
            {m === mode && <Tick />}
          </button>
        ))}
      </div>
      {asking && (
        <div
          className="v-mnote"
          style={{ background: "var(--warn-soft)", color: "var(--warn-text)" }}
          role="alertdialog"
          aria-label="Allow Auto?"
          data-testid="composer-auto-ask"
        >
          Auto lets the agent change files without asking you. Inspa asks this only once.
          <button
            type="button"
            className="v-li"
            data-testid="composer-auto-ok"
            onMouseDown={noBlur}
            onClick={() => {
              try {
                localStorage.setItem(AUTO_KEY, "1");
              } catch {
                // Blocked storage: it asks again next time.
              }
              onPick("auto");
            }}
          >
            Allow Auto
          </button>
        </div>
      )}
    </>
  );
}

/** How the agent works: which engine it uses, and the way to one of your own. */
export function EngineMenu({ root, onClose, engines, onMake }: { root: HTMLElement | null; onClose: () => void; engines: Engines; onMake: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <ComposerPop root={root} opener="composer-engine" label="Engine" testId="composer-engine-menu" onClose={onClose} className="ed-cmenu--agent">
      <div className="v-gh">Engine</div>
      <div role="menu" aria-label="Engine">
        {engines.engines.map((e) => (
          <button
            key={e.id}
            type="button"
            role="menuitemradio"
            aria-checked={e.id === engines.use}
            className="ed-where-row"
            data-testid={`composer-engine-${e.id}`}
            onMouseDown={noBlur}
            onClick={() =>
              e.id === engines.use
                ? onClose()
                : void putInUse(e.id).then(onClose, (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)))
            }
          >
            <span>
              <b>{e.name}</b>
              {e.line}
            </span>
            {e.id === engines.use && <Tick />}
          </button>
        ))}
      </div>
      {[failed, ...engines.problems].map(
        (p) =>
          p && (
            <div className="v-mnote" role="alert" key={p}>
              {p}
            </div>
          ),
      )}
      <div className="v-sep" role="separator" />
      <button type="button" className="v-li" data-testid="composer-engine-make" onMouseDown={noBlur} onClick={onMake}>
        <span>Make your own…</span>
      </button>
    </ComposerPop>
  );
}

const WHERE_NOTE: Record<Where, string> = {
  app: "Changes your app. Included in the pull request.",
  prototype: "Tries an idea. Left out of the pull request.",
  background: "Changes your app on a copy while you keep working.",
};
const WHERES: readonly Where[] = ["app", "prototype", "background"];

/** Where the next change goes, and what the agent may do without asking. */
export function ModeMenu({
  root,
  onClose,
  where,
  onWhere,
  mode,
  onMode,
}: {
  root: HTMLElement | null;
  onClose: () => void;
  where: Where;
  onWhere: (where: Where) => void;
  mode: PermissionMode;
  onMode: (mode: PermissionMode) => void;
}) {
  return (
    <ComposerPop root={root} opener="composer-where" label="Mode" testId="composer-where-menu" onClose={onClose} className="ed-cmenu--agent">
      <div className="v-gh">Mode</div>
      <div role="menu" aria-label="Mode">
        {WHERES.map((w) => (
          <button
            key={w}
            type="button"
            role="menuitemradio"
            aria-checked={w === where}
            className="ed-where-row"
            data-where={w}
            data-testid={`composer-where-${w}`}
            onMouseDown={noBlur}
            onClick={() => onWhere(w)}
          >
            <span>
              <b>{WHERE_LABEL[w]}</b>
              {WHERE_NOTE[w]}
            </span>
            {w === where && <Tick />}
          </button>
        ))}
      </div>
      <ModeRows mode={mode} onPick={onMode} />
    </ComposerPop>
  );
}
