/** Sizes a page, moving the pages it would cover out of the way, as one step of Undo. */
import type { Frame } from "../doc.js";
import { undoRouter } from "../undo/undoRouter.js";
import type { FrameCommands } from "./commands.js";
import { makeRoom } from "./sizes.js";

export const resizeTo = ({ move, resize }: FrameCommands, page: Frame, w: number, h: number, frames: readonly Frame[]) =>
  undoRouter.asOne(() => {
    for (const m of move ? makeRoom(page, w, h, frames) : []) move!(m.id, m.x, m.y);
    resize?.(page.id, w, h);
  });
