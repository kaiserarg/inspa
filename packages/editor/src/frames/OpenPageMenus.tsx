/**
 * The open page's menus: its size (Desktop, Tablet, Phone, each with its width × height, or one typed by hand), its
 * state (the looks the page really has, by name, its pinned ones after them, and a new one), and its tag.
 */
import { useState, type ReactNode } from "react";
import { compose } from "../composer/compose.js";
import type { Frame } from "../doc.js";
import { useAskInApp } from "../drafts/adding.js";
import { TagRows, tagName, useFrameTag } from "../drafts/FrameTag.js";
import { stepOfFrame, usePrototypes } from "../drafts/prototypes.js";
import { agentName } from "../history/turns.js";
import { can } from "../people/roles.js";
import { useRole } from "../people/useRole.js";
import { useDoc, useSession } from "../stores.js";
import { tip } from "../surfaces/tips.js";
import { toast } from "../surfaces/toasts.js";
import { useAppViewports, useFrameCommands, useFrameFacts, type FrameFacts } from "./facts.js";
import { Chevron, ChipAction, ChipMenu, useChipMenu } from "./SizeChip.js";
import { SizeFields } from "./SizeFields.js";
import { resizeTo } from "./resizeTo.js";
import { sizeRows, sizeText } from "./sizes.js";
import { LIVE_NAME, LIVE_STATE, menuStates, orderedStates, shownState, stateName } from "./states.js";
import "./frame-states.css";

function Picker({
  label,
  testId,
  value,
  face,
  children,
  onClosed,
}: {
  label: string;
  testId: string;
  value: string;
  face: ReactNode;
  children: (close: () => void) => ReactNode;
  onClosed?: () => void;
}) {
  const { chip, at, toggle, close } = useChipMenu(12);
  return (
    <>
      <button
        ref={chip}
        type="button"
        className="ed-tool pg-drop"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        data-testid={testId}
        data-value={value}
        onClick={() => {
          if (at) onClosed?.();
          toggle();
        }}
      >
        {face}
        <Chevron />
      </button>
      {at && (
        <ChipMenu
          label={label.split(":")[0]!}
          at={at}
          opener={chip.current}
          testId={`${testId}-menu`}
          onClose={(refocus) => {
            // A press outside takes the menu away before the field in it hears that it lost the keyboard.
            if (!refocus) (document.activeElement as HTMLElement | null)?.blur();
            close(refocus);
            onClosed?.();
          }}
        >
          {children(() => (close(true), onClosed?.()))}
        </ChipMenu>
      )}
    </>
  );
}

function Choice({ id, on, onPick, children }: { id: string; on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <div
      role="menuitemradio"
      aria-checked={on}
      tabIndex={-1}
      className={`v-li${on ? " v-li--on" : ""}`}
      data-item={id}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onPick();
      }}
    >
      {children}
    </div>
  );
}

export function SizePicker({ page }: { page: Frame }) {
  const commands = useFrameCommands();
  const frames = useDoc((s) => s.frames);
  const sizes = sizeRows(useAppViewports(), true, page.h).sort((a, b) => b.width - a.width);
  if (!commands.resize) return <span className="ed-mono pg-w">{sizeText(page.w, page.h)}</span>;
  const now = sizes.find((d) => d.width === page.w && d.height === page.h);
  const size = (w: number, h: number) => void resizeTo(commands, page, w, h, frames);
  const name = now?.label ?? "Custom";
  return (
    <Picker
      label={`Size: ${name}, ${sizeText(page.w, page.h)}`}
      testId="open-page-size"
      value={name}
      face={
        <>
          {name}
          <span className="pg-res">{sizeText(page.w, page.h)}</span>
        </>
      }
    >
      {(close) => (
        <>
          {sizes.map((d) => (
            <Choice
              key={d.id}
              id={d.label}
              on={d === now}
              onPick={() => {
                close();
                if (d !== now) size(d.width, d.height);
              }}
            >
              <span>{d.label}</span>
              <span className="r">{d.hint}</span>
            </Choice>
          ))}
          <div className="v-sep" role="separator" />
          <div className="pg-custom">
            <span>Custom</span>
            <SizeFields key={page.id} w={page.w} h={page.h} onSize={size} />
          </div>
        </>
      )}
    </Picker>
  );
}

/** A page of the app whose states are still being found. */
export const statesUnknown = (facts: FrameFacts | null): boolean => !!facts && facts.kind === "route" && (!!facts.statesPending || !facts.states.length);

/** Always in the bar, with one state too: this is where a page's states are, and where a new one is made. */
export function StatePicker({ page }: { page: Frame }) {
  const facts = useFrameFacts(page.id);
  const { switchState, deletePinned } = useFrameCommands();
  const [making, setMaking] = useState(false);
  const waiting = statesUnknown(facts);
  const now = facts ? shownState(facts) : undefined;
  // Until every state is known only the first and the one showing are listed: a row never moves under the pointer.
  const states = menuStates(facts?.states ?? []).filter((s) => !waiting || s.id === LIVE_STATE || s === now);
  const name = now ? stateName(now) : LIVE_NAME;
  return (
    <Picker label={`State: ${name}`} testId="open-page-state" value={now?.id ?? ""} face={name} onClosed={() => setMaking(false)}>
      {(close) =>
        making ? (
          <NewState page={page} close={close} />
        ) : (
          <>
            {!states.length && (
              <Choice id="" on onPick={close}>
                <span>{LIVE_NAME}</span>
              </Choice>
            )}
            {states.map((s) => (
              <Choice
                key={s.id}
                id={s.id}
                on={s === now}
                onPick={() => {
                  close();
                  if (s !== now) switchState?.(page.id, s.id);
                }}
              >
                {s.thumbnail ? <img className="v-tn" src={s.thumbnail} alt="" /> : <span className="v-tn v-tn--loading" aria-hidden="true" />}
                <span>{stateName(s)}</span>
                {s.kind === "pinned" && deletePinned && (
                  <button
                    type="button"
                    className="v-ib ed-state-delete"
                    aria-label={`Delete ${s.label}`}
                    data-testid="state-delete"
                    {...tip("Delete")}
                    onClick={(e) => {
                      e.stopPropagation();
                      close();
                      deletePinned(page.id, s.id);
                    }}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path
                        d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M7 7v3.5M9 7v3.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                )}
              </Choice>
            ))}
            {waiting && (
              <p className="ed-state-wait" role="status">
                Looking for more states…
              </p>
            )}
            <NewStateRow page={page} onOpen={() => setMaking(true)} />
          </>
        )
      }
    </Picker>
  );
}

/** What this person can do to make a state of this page. */
function useStateMakers(page: Frame) {
  const facts = useFrameFacts(page.id);
  const { pinState, addState, switchState } = useFrameCommands();
  const step = usePrototypes((s) => !!stepOfFrame(s.list, page.id));
  const ask = useAskInApp(page);
  const mayAsk = can(useRole(), "prompt");
  const app = !step && !page.draft && (!facts || facts.kind === "route");
  const make =
    app && ask && addState
      ? (name: string) =>
          void addState(page.id, name).then((made) => {
            if (!made) return void toast("Couldn't make the state");
            switchState?.(page.id, made.state);
            ask(
              `Add a "${name}" state to ${page.name}, built from the app's own components. Show it when that is really the case, if the page can tell. In development, also show it when the page is opened at ${made.address}, so it can be looked at on its own. The page without that address stays as it is.`,
            );
          })
      : !app && mayAsk
        ? (name: string) => void compose({ text: `Add a step that shows ${page.name} when it is "${name}": `, where: "prototype" })
        : undefined;
  return {
    make,
    save: app && pinState ? (name: string) => pinState(page.id, name) : undefined,
    // The ones it can be in and shows nothing for: found by themselves once they are there.
    missing:
      app && ask
        ? orderedStates(facts?.states ?? [])
            .filter((s) => s.missing)
            .map((s) => ({
              name: stateName(s),
              run: () =>
                ask(
                  `Design the ${stateName(s).toLowerCase()} state of ${page.name}, built from the app's own components. Right now the page shows ${NOW_SHOWS[s.missing!]} then.`,
                ),
            }))
        : [],
  };
}

const NOW_SHOWS = { normal: "the same as always", blank: "nothing at all", loading: "its loading state", empty: "its empty state" } as const;

function NewStateRow({ page, onOpen }: { page: Frame; onOpen: () => void }) {
  const { make, save } = useStateMakers(page);
  if (!make && !save) return null;
  return (
    <>
      <div className="v-sep" role="separator" />
      <ChipAction id="new-state" label="New state" run={onOpen} />
    </>
  );
}

function NewState({ page, close }: { page: Frame; close: () => void }) {
  const { make, save, missing } = useStateMakers(page);
  const agent = useSession((s) => s.facts.agent);
  const [name, setName] = useState("");
  const said = name.trim();
  const then = (run: (name: string) => void) => () => {
    close();
    run(said);
  };
  return (
    <form
      className="ed-newstate"
      aria-label="New state"
      data-testid="new-state"
      onSubmit={(e) => {
        e.preventDefault();
        const run = make ?? save;
        if (said && run) then(run)();
      }}
    >
      <label>
        New state of {page.name}
        <input
          className="ip-kit-input"
          placeholder="Trial ended"
          value={name}
          maxLength={60}
          // biome-ignore lint/a11y/noAutofocus: the person just asked for this field
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {make && (
        <button type="submit" className="ip-kit-btn ip-kit-btn--primary" disabled={!said} data-testid="new-state-make">
          {agent ? `Make it with ${agentName(agent)}` : "Make it"}
        </button>
      )}
      {save && (
        <button
          type={make ? "button" : "submit"}
          className="ip-kit-btn"
          disabled={!said}
          data-testid="new-state-save"
          {...(make ? { onClick: then(save) } : {})}
        >
          Save what's on screen now
        </button>
      )}
      {missing.length > 0 && (
        <div className="ed-newstate-m">
          <span>Not designed yet</span>
          {missing.map((m) => (
            <button
              key={m.name}
              type="button"
              className="ip-kit-btn ip-kit-btn--sm"
              data-testid="new-state-missing"
              onClick={() => {
                close();
                m.run();
              }}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

/** In app, or Prototype: the same choice as on the page's name line. */
export function TagPicker({ page }: { page: Frame }) {
  const tag = useFrameTag(page);
  if (!tag) return null;
  const name = tagName(tag.prototype);
  if (!tag.set) return tag.prototype ? <span className="pt-tag">{name}</span> : null;
  return (
    <Picker
      label={`Goes in: ${name}`}
      testId="open-page-tag"
      value={tag.prototype ? "prototype" : "app"}
      face={tag.prototype ? <span className="pt-tag">{name}</span> : name}
    >
      {(close) => <TagRows tag={tag} close={close} />}
    </Picker>
  );
}
