/** Overlay protocol: copy and paste. What the page knows of an element that its source doesn't say. */

import { z } from "zod";
import { BoxRefSchema } from "./styles.js";
import { VersionSchema } from "./version.js";

/**
 * One way an element is written, with the values it was drawn with: the host element itself, or a component it is the
 * root of. In `props`, a value is itself when it is JSON; `{ $el: props }` is an element, `{ $fn: true }` a function and
 * `{ $no: true }` anything else. `children` is always a list, one entry for each child as JSX counts them.
 */
export const DrawnAsSchema = z.object({ name: z.string(), props: z.record(z.string(), z.unknown()) });
export type DrawnAs = z.infer<typeof DrawnAsSchema>;

export const DrawnElementSchema = z.object({
  /** The element itself first, then each component it is the root of, inner to outer. */
  as: z.array(DrawnAsSchema),
  /** It sits in a line of text, so only a space in the code keeps the next one off it. */
  inline: z.boolean(),
  /** The same for something added at its end. */
  inlineInside: z.boolean(),
  /** Nothing goes inside it: a button, a link, a field, a picture. */
  leaf: z.boolean(),
});
export type DrawnElement = z.infer<typeof DrawnElementSchema>;

/** UI → app: how were these elements drawn? */
export const GetDrawnMessageSchema = z.object({
  type: z.literal("inspa:get-drawn"),
  version: VersionSchema,
  requestId: z.string(),
  items: z.array(BoxRefSchema),
});
export type GetDrawnMessage = z.infer<typeof GetDrawnMessageSchema>;

/** App → UI: the answer, in the order asked, to the origin that asked. Null: not on the page. */
export const DrawnMessageSchema = z.object({
  type: z.literal("inspa:drawn"),
  version: VersionSchema,
  requestId: z.string(),
  items: z.array(DrawnElementSchema.nullable()),
});
export type DrawnMessage = z.infer<typeof DrawnMessageSchema>;

export const CopyToUiMessageSchema = DrawnMessageSchema;
export type CopyToUiMessage = z.infer<typeof CopyToUiMessageSchema>;
export const CopyToOverlayMessageSchema = GetDrawnMessageSchema;
export type CopyToOverlayMessage = z.infer<typeof CopyToOverlayMessageSchema>;
