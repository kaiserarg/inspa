import type { MarkBox } from "@inspa/protocol";
import { describe, expect, it } from "vitest";
import { buildTree } from "./hit.js";
import { layersAt, selectLayerItem } from "./selectLayer.js";
import type { ElementRef } from "./selection.js";

const box = (tag: string, x: number, y: number, width: number, height: number): MarkBox => ({ src: `a.tsx:${x}:${y}`, tag, x, y, width, height });

describe("layersAt", () => {
  // A card with a button, an overlay over both, and an icon in the button.
  const tree = buildTree([
    box("div", 0, 0, 200, 100),
    box("button", 10, 10, 80, 30),
    box("svg", 14, 14, 20, 20),
    box("path", 16, 16, 10, 10),
    box("div", 0, 0, 200, 100),
    box("p", 10, 60, 80, 20),
  ]);
  const tags = (x: number, y: number) => layersAt(tree, x, y).map((i) => tree.nodes[i]!.box.tag);

  it("lists what is at the point, front first, then what is around it, an icon whole", () => {
    expect(tags(20, 20)).toEqual(["div", "svg", "button", "div"]);
    expect(tree.nodes[layersAt(tree, 20, 20)[0]!]!.i).toBe(4);
  });

  it("leaves out what is beside the point, and is empty off the page", () => {
    expect(tags(20, 65)).toEqual(["p", "div", "div"]);
    expect(tags(500, 500)).toEqual([]);
  });
});

describe("selectLayerItem", () => {
  const ref = (name: string, more: Partial<ElementRef> = {}): ElementRef => ({
    frameId: "f",
    src: `a.tsx:1:1`,
    nth: 0,
    box: { x: 0, y: 0, width: 1, height: 1 },
    name,
    isComponent: false,
    ...more,
  });

  it("names the rows as the Design panel does, and picks and points at the row's own element", () => {
    const layers = [ref("div"), ref("StatusPill", { isComponent: true }), ref("section", { section: "Hero" })];
    const done: string[] = [];
    const item = selectLayerItem(
      layers,
      (r) => done.push(`pick ${r.name}`),
      (r) => {
        done.push(`point ${r.name}`);
        return () => done.push("off");
      },
    );
    expect(item.children!.map((c) => c.label)).toEqual(["Box", "StatusPill", "<Hero>"]);
    item.children![1]!.run!();
    item.children![0]!.point!()();
    expect(done).toEqual(["pick StatusPill", "point div", "off"]);
  });
});
