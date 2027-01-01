/** The prototypes' surfaces over the canvas (Play), every frame's tag, and the look at a new one. */
import { useEffect, useRef } from "react";
import type { Frame } from "../doc.js";
import { registerFrameChip } from "../frames/FrameHeader.js";
import { CHIPS_MIN_PX } from "../frames/header.js";
import { useDoc, useView } from "../stores.js";
import { useAddToApp } from "./adding.js";
import { TagChip } from "./FrameTag.js";
import { useLookAt } from "./lookAt.js";
import { Play } from "./Play.js";
import { stepOfFrame, usePrototypes } from "./prototypes.js";
import "./prototypes.css";

export function PrototypeSurfaces() {
  useAddToApp();
  useLookAtNew();
  return <Play />;
}

/** A prototype made just now: the canvas goes to its steps once they are there. */
function useLookAtNew() {
  const look = useLookAt();
  const list = usePrototypes((s) => s.list);
  const frames = useDoc((s) => s.frames);
  const loaded = usePrototypes((s) => s.loaded);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!loaded) return;
    // The ones there when the editor opened are not news.
    if (!seen.current) {
      seen.current = new Set(list.map((p) => p.slug));
      return;
    }
    for (const p of list) {
      if (seen.current.has(p.slug)) continue;
      if (look(p)) seen.current.add(p.slug);
    }
  }, [list, frames, loaded]);
}

function StepNumber({ frame }: { frame: Frame }) {
  const n = usePrototypes((s) => stepOfFrame(s.list, frame.id)?.n);
  return n === undefined ? null : (
    <span className="pt-n pt-n-frame" data-testid="prototype-frame-number">
      {n}
    </span>
  );
}

/** A step that shows a page of the app is that page: it has its tag there. */
function Tag({ frame }: { frame: Frame }) {
  const app = usePrototypes((s) => !!stepOfFrame(s.list, frame.id)?.step.route);
  // On a narrow frame the name keeps the room: no "In app", which most pages are, and a dot for Prototype.
  const narrow = useView((s) => frame.w * s.camera.zoom < CHIPS_MIN_PX);
  return (
    <>
      <StepNumber frame={frame} />
      {app ? !narrow && <span className="pt-app">In app</span> : <TagChip frame={frame} narrow={narrow} />}
    </>
  );
}

registerFrameChip({ id: "prototype", order: 0, kind: "state", always: true, Chip: Tag });
