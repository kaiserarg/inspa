/**
 * The tag on a page: In app, or Prototype. A page is in the app until someone says it is a prototype, and then it stays
 * out of the pull request. It is in the page's header, in the bar of a page open alone, and in the frame's menu.
 */
import type { Frame } from "../doc.js";
import { bare } from "../designs/model.js";
import { isPage } from "../deletes/deletes.js";
import { useFrameCommands, useFrameFacts } from "../frames/facts.js";
import { useChipTone } from "../frames/FrameHeader.js";
import { Chevron, ChipMenu, ChipRow, useChipMenu } from "../frames/SizeChip.js";
import { useCommands, useDocApi, useViewApi } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { undoRouter } from "../undo/undoRouter.js";
import { addToApp } from "./adding.js";
import { prototypes, stepOfFrame, usePrototypes } from "./prototypes.js";
import "./prototypes.css";

export interface FrameTag {
  prototype: boolean;
  /** Left out for someone who can't change it. */
  set?: (prototype: boolean) => void;
}

/** The tag of a frame, or null for one that has none: a version waiting for a pick, a size or a state of a page, a drawing. */
export function useFrameTag(frame: Frame): FrameTag | null {
  const { prototypes: cmd } = useCommands();
  const { makeReal } = useFrameCommands();
  const facts = useFrameFacts(frame.id);
  const docs = useDocApi();
  const view = useViewApi();
  const step = stepOfFrame(
    usePrototypes((s) => s.list),
    frame.id,
  );
  const tagged = usePrototypes((s) => s.tagged.includes(bare(frame.route)));
  if (step) return step.step.screen ? { prototype: true, ...(cmd ? { set: (on) => void (on || addToApp(step.proto.slug, step.step.id)) } : {}) } : null;
  if (facts?.take) return null;
  if (facts?.kind === "draft") return { prototype: true, ...(makeReal ? { set: (on) => void (on || makeReal(frame.id)) } : {}) };
  if (!isPage(frame) || (facts && facts.kind !== "route")) return null;
  if (!cmd) return { prototype: tagged };
  const set = (on: boolean) => {
    // A page in the selection takes the other pages of it along.
    const { selection } = view.getState();
    const frames = selection.includes(frame.id) ? docs.getState().frames.filter((f) => selection.includes(f.id) && isPage(f)) : [frame];
    const now = prototypes.getState().tagged;
    const routes = [...new Set(frames.map((f) => bare(f.route)))].filter((r) => now.includes(r) !== on);
    if (!routes.length) return;
    const what = frames.length === 1 ? frame.name : `${routes.length} pages`;
    const say = (e: unknown) => void toast(e instanceof Error && e.message ? e.message : "Couldn't change the tag");
    cmd.tag(routes, on).then(() => {
      const undo = undoRouter.add({ undo: () => void cmd.tag(routes, !on).catch(say), redo: () => void cmd.tag(routes, on).catch(say) });
      const many = routes.length > 1;
      toast(
        on
          ? `${what} ${many ? "are prototypes" : "is a prototype"} now, and ${many ? "stay" : "stays"} out of your pull request`
          : `${what} ${many ? "are" : "is"} in your app again`,
        { undo },
      );
    }, say);
  };
  return { prototype: tagged, set };
}

export const tagName = (prototype: boolean) => (prototype ? "Prototype" : "In app");

/** Its two rows. */
export function TagRows({ tag, close }: { tag: FrameTag; close: (refocus: boolean) => void }) {
  const pick = (prototype: boolean) => () => {
    close(true);
    if (prototype !== tag.prototype) tag.set?.(prototype);
  };
  return (
    <>
      <ChipRow id="app" on={!tag.prototype} label="In app" hint="Included in your pull request" pick={pick(false)} />
      <ChipRow id="prototype" on={tag.prototype} label="Prototype" hint="Left out of your pull request" pick={pick(true)} />
    </>
  );
}

export function TagChip({ frame, narrow }: { frame: Frame; narrow?: boolean }) {
  const tag = useFrameTag(frame);
  const tone = useChipTone();
  const { chip, at, toggle, close } = useChipMenu();
  if (!tag || (narrow && !tag.prototype && !at)) return null;
  if (!tag.set)
    return tag.prototype ? (
      <span className="pt-tag" data-narrow={narrow ? "" : undefined} title={narrow ? "Prototype" : undefined}>
        {narrow ? "" : "Prototype"}
      </span>
    ) : null;
  return (
    <>
      <button
        ref={chip}
        type="button"
        className={tag.prototype ? "pt-tag pt-tag-btn" : "v-chip ed-chipbtn"}
        aria-label={`${frame.name}: ${tagName(tag.prototype)}`}
        title={narrow ? tagName(tag.prototype) : undefined}
        data-narrow={narrow ? "" : undefined}
        aria-haspopup="menu"
        aria-expanded={!!at}
        data-open={at ? "" : undefined}
        data-testid="frame-tag"
        data-value={tag.prototype ? "prototype" : "app"}
        {...(tag.prototype ? {} : { "data-tone": tone })}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={toggle}
      >
        {!narrow && (
          <>
            {tagName(tag.prototype)}
            <Chevron />
          </>
        )}
      </button>
      {at && (
        <ChipMenu label={`Where ${frame.name} goes`} at={at} opener={chip.current} onClose={close} testId="frame-tag-menu">
          <TagRows tag={tag} close={close} />
        </ChipMenu>
      )}
    </>
  );
}
