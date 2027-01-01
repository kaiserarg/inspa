/** Pages, in the left panel: every page and prototype, or the steps of the prototype that is open. */
import { PrototypePanel } from "../drafts/PrototypePanel.js";
import { usePrototypes } from "../drafts/prototypes.js";
import type { SnapshotSource } from "../snapshots.js";
import type { PanelCamera } from "./flights.js";
import { ScreensPanel } from "./ScreensPanel.js";

export function PagesPanel({ camera, snapshots }: { camera: PanelCamera; snapshots?: SnapshotSource }) {
  const proto = usePrototypes((s) => s.list.find((p) => p.slug === s.open));
  return proto ? <PrototypePanel key={proto.slug} proto={proto} /> : <ScreensPanel camera={camera} {...(snapshots ? { snapshots } : {})} />;
}
