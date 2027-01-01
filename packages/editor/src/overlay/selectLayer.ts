/**
 * "Select layer" in an element's right-click menu: everything at the point pressed, the front one first, then what is
 * around it, so something covered, or a box round a full one, can be picked with the mouse. Read from the cached box
 * tree (hit.ts), like hover: later in the document is in front.
 */
import { calledOf } from "../inspector/context.js";
import type { MenuItem } from "../surfaces/menu.js";
import type { BoxTree } from "./hit.js";
import type { ElementRef } from "./selection.js";

/** The nodes under (x, y), front first. An icon is one thing: what it is drawn with isn't listed. */
export function layersAt(tree: BoxTree, x: number, y: number): number[] {
  const inIcon = (i: number) => {
    for (let p = tree.nodes[i]!.parent; p !== null; p = tree.nodes[p]!.parent) if (tree.nodes[p]!.box.tag === "svg") return true;
    return false;
  };
  const under: number[] = [];
  for (let i = tree.nodes.length - 1; i >= 0; i--) {
    const b = tree.nodes[i]!.box;
    if (x >= b.x && y >= b.y && x < b.x + b.width && y < b.y + b.height && !inIcon(i)) under.push(i);
  }
  return under;
}

/** What the Design panel calls it. */
export const layerName = (ref: ElementRef): string => (ref.section ? `<${ref.section}>` : calledOf(ref));

/** The menu row and its list; pointing at a layer runs `point`, which answers how to undo it. */
export function selectLayerItem(layers: readonly ElementRef[], pick: (ref: ElementRef) => void, point: (ref: ElementRef) => () => void): MenuItem {
  return {
    id: "select-layer",
    label: "Select layer",
    group: true,
    children: layers.map((ref, i) => ({ id: `layer-${i}`, label: layerName(ref), run: () => pick(ref), point: () => point(ref) })),
  };
}
