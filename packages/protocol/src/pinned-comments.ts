/**
 * Comments in reviewer mode: on a part of a page of a design that is kept beside a pull request. They are drafts on the
 * reviewer's computer (cli `reviewer/drafts.ts`) until they are sent to that pull request (cli `launcher/pull-comments.ts`),
 * and are read from there again with their place. The page (editor `reviewer/comments/`) asks the reviewer's own server.
 *
 * A place comes from the design's page or from a comment on GitHub, both written by strangers: it is only ever looked
 * up in the design and shown as text.
 */
import { z } from "zod";
import { MAX_REVIEW_TEXT } from "./commands/reviews.js";

export const MAX_PIN_DRAFTS = 100;
export const MAX_PART_TEXT = 80;

/** How to find a part of a page again. `steps` go down from the element with `id`, or from `body`: `main:1/button:2`. */
export const PagePartSchema = z.object({
  id: z
    .string()
    .regex(/^[A-Za-z][\w-]{0,80}$/)
    .optional(),
  steps: z
    .string()
    .max(1500)
    .regex(/^(?:[A-Za-z][\w.-]*:\d{1,4}(?:\/|$))*$/),
  tag: z.string().regex(/^[A-Za-z][\w.-]{0,60}$/),
  /** Its words, for people, and to find it when the page around it changed. */
  text: z.string().max(MAX_PART_TEXT),
});
export type PagePart = z.infer<typeof PagePartSchema>;

const Share = z.number().min(0).max(1);

export const PinPlaceSchema = z.object({
  /** The design's page: its name, and its file in the package. */
  page: z.string().min(1).max(300),
  src: z.string().min(1).max(2000),
  /** Where in the app, when the person had clicked on to another address. */
  at: z.string().max(500).optional(),
  /** Without one it is about the page. */
  part: PagePartSchema.optional(),
  /** The point, as shares of the part's box, or of the page's. */
  x: Share,
  y: Share,
});
export type PinPlace = z.infer<typeof PinPlaceSchema>;

export const PinIdSchema = z.string().regex(/^[\w-]{8,64}$/);

export const PinDraftSchema = z.object({
  id: PinIdSchema,
  place: PinPlaceSchema,
  /** The version of the design it was written on. */
  version: z.number().int().positive(),
  text: z.string().trim().min(1).max(MAX_REVIEW_TEXT),
});
export type PinDraft = z.infer<typeof PinDraftSchema>;

export const VerdictSchema = z.enum(["good", "changes"]);
export type Verdict = z.infer<typeof VerdictSchema>;
export const VERDICTS: Record<Verdict, string> = { good: "Looks good", changes: "Needs changes" };

/** One that is on the pull request. */
export interface PinnedRemark {
  id: string;
  author: string;
  text: string;
  /** When it was written, as an ISO date. */
  at: string;
  /** Its page on GitHub. */
  url: string;
  version: number;
  place?: PinPlace;
  verdict?: Verdict;
}

export interface PinnedComments {
  /** `owner/name`, and the pull request in it. */
  repo: string;
  number: number;
  url: string;
  signedIn: boolean;
  /** Oldest first. */
  remarks: PinnedRemark[];
  /** `tried`: GitHub was asked to take it and the answer never came. It can't be changed until that is known. */
  drafts: (PinDraft & { tried?: true })[];
  verdict: { is: Verdict; tried?: true } | null;
  /** Why what is on the pull request couldn't be read. */
  error?: string;
}

export type OutgoingVerdict = { is: Verdict; text: string } & (
  | { how: "review"; commit: string }
  /** `newer`: there is a newer version. `changed`: the code isn't what the design was made from. `unknown`: that can't be told. */
  | { how: "comment"; why: "newer" | "changed" | "unknown" }
);

/** What Send would put on the pull request. */
export interface OutgoingComments {
  repo: string;
  number: number;
  /** The GitHub account it is sent as. */
  as: string;
  visibility: "public" | "internal" | "private" | "unknown";
  comments: { id: string; where: string; text: string }[];
  verdict: OutgoingVerdict | null;
  /** Sent back with the press, so that only what was shown is sent. */
  digest: string;
}

const KINDS: Readonly<Record<string, string>> = {
  a: "link",
  button: "button",
  img: "picture",
  svg: "picture",
  picture: "picture",
  video: "video",
  input: "field",
  textarea: "field",
  select: "field",
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`h${n}`, "heading"])),
};
export const partKind = (part: PagePart): string => KINDS[part.tag.toLowerCase()] ?? "part";

/** The place in words: `Cart, button “Pay now”`. `quote` sets off what the design's page says. */
export function placeWords({ page, at, part }: PinPlace, quote = (s: string) => `“${s}”`, name = (s: string) => s): string {
  const words = part?.text.trim();
  return [name(page), ...(at ? [`at ${name(at)}`] : []), ...(part ? [words ? `${partKind(part)} ${quote(words)}` : `a ${partKind(part)}`] : [])].join(", ");
}
