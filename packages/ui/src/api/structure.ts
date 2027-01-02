// No-agent structure edits: wrap, unwrap, duplicate/delete, move, reset element (`/api/wrap`, `/api/structure`, …).
import type { DuplicatedText, ElementClip, PasteHints } from "@inspa/editor";
import type { DrawnAs } from "@inspa/protocol";
import { ApiError, readJson, type Http } from "./http.js";
import type { TextEditResponse } from "./text.js";

/** `POST /api/wrap` (#367): the elements' call sites with their current rects. */
export interface WrapRequest {
  items: Array<{ src: string; rect?: { x: number; y: number; width: number; height: number } }>;
  route?: string;
}

/** `POST /api/unwrap` (#491): the wrapper's call site. */
export interface UnwrapRequest {
  src: string;
  route?: string;
}

export interface StructureRequest {
  op: "duplicate" | "delete";
  /** The selected elements' call sites (`usage` if they have one, else `src`). */
  srcs: string[];
  /** Pages (#264): the app route the designer is on. */
  route?: string;
}

export interface StructureResponse extends TextEditResponse {
  op: "duplicate" | "delete";
  /** Duplicate: where each copy starts (`file:line:col`); delete: empty. */
  srcs: string[];
  /** Duplicate: what it did to each file. */
  texts?: DuplicatedText[];
}

export interface CopyRequest {
  srcs: string[];
  /** How the page drew each of them, in the order of `srcs`. */
  drawn?: (readonly DrawnAs[] | null)[];
  /** The originals are deleted next. */
  cut?: boolean;
}

export interface PasteRequest {
  /** The call site of the element it goes beside, or into. */
  target: string;
  clip: ElementClip;
  hints?: PasteHints;
  route?: string;
}

export interface PasteResponse extends TextEditResponse {
  /** Where each pasted element starts. */
  srcs: string[];
}

export interface MoveRequest {
  /** The moved element's call site (`usage` if it has one, else `src`). */
  src: string;
  /** The call site of the sibling it now sits next to. */
  target: string;
  where: "before" | "after";
  /** Pages (#264): the app route the designer is on. */
  route?: string;
}

/** Reset element to session start (#470): what `GET /api/revert-element` answers. */
export interface RevertElementInfo {
  changed: boolean;
  tag?: string;
  /** Why it can't be reset (`no-session`, `unchanged`, `new`, `unmapped`, …), with `error` saying it in words. */
  reason?: string;
  error?: string;
}

export interface RevertElementResponse extends TextEditResponse {
  tag: string;
}

export interface StructureApi {
  /**
   * Wrap in stack (#367): wrap 2+ sibling elements in one flex container, no agent (`POST /api/wrap`).
   * `src` in the answer is the new container. Rejects with an ApiError whose `reason` is
   * `not-siblings`, `not-adjacent`, `different-files`, `too-few`, `not-found`, `busy`, ….
   */
  wrapElements?(req: WrapRequest): Promise<TextEditResponse>;
  /**
   * Unwrap (#491): replace a wrapper with its children, no agent (`POST /api/unwrap`). `src` in the
   * answer is where the kept content starts. Rejects with an ApiError whose `reason` is
   * `component`, `empty`, `list`, `not-found`, `busy`, ….
   */
  unwrapElement?(req: UnwrapRequest): Promise<TextEditResponse>;
  /**
   * Duplicate / delete (#381): copy each selected element's JSX right after itself, or remove it,
   * no agent (`POST /api/structure`). Rejects with an ApiError whose `reason` is `root`, `list`,
   * `expression`, `nested`, `not-found`, `busy`, …. For a duplicate, `srcs` are where the copies start.
   */
  structureEdit?(req: StructureRequest): Promise<StructureResponse>;
  /** Copy elements, no agent and no file changed (`POST /api/copy`): what `pasteElements` takes. */
  copyElements?(req: CopyRequest): Promise<ElementClip>;
  /** Paste copied elements with the imports they need, no agent (`POST /api/paste`). Rejects with an ApiError in words. */
  pasteElements?(req: PasteRequest): Promise<PasteResponse>;
  /**
   * Drag to reorder (#340): move the JSX at `src` before/after `target`, no agent (`POST /api/move`).
   * Rejects with an ApiError whose `reason` is `list`, `expression`, `scope`, `mixed`, `cross-file`,
   * `nested`, `unchanged`, `not-found`, `busy`, …. The answer's `src` is where the element starts now.
   */
  moveElement?(req: MoveRequest): Promise<TextEditResponse>;
  /**
   * Reset element to session start (#470): has the element at `target` changed in this session
   * (`GET /api/revert-element`)? `changed: false` comes with `reason` and `error` (the tooltip).
   */
  revertElementInfo?(target: string): Promise<RevertElementInfo>;
  /** Reset element to session start (#470): do it, as one step, no agent (`POST /api/revert-element`). */
  revertElement?(req: { target: string; route?: string }): Promise<RevertElementResponse>;
}

const refused = (res: Response, body: Record<string, unknown>) =>
  new ApiError(
    typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim(),
    res.ok ? 500 : res.status,
    typeof body.reason === "string" ? body.reason : undefined,
  );

export function structureApi({ base, fetchImpl }: Http): StructureApi {
  return {
    async wrapElements(req) {
      const res = await fetchImpl(base + "/api/wrap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.ok ? 500 : res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      return {
        file: String(body.file ?? ""),
        src: String(body.src ?? ""),
        files: Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : [],
        ...(body.diffs !== undefined ? { diffs: body.diffs } : {}),
        message: typeof body.message === "string" ? body.message : "Wrap in stack",
        ...(typeof body.step === "number" ? { step: body.step } : {}),
      };
    },
    async unwrapElement(req) {
      const res = await fetchImpl(base + "/api/unwrap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.ok ? 500 : res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      return {
        file: String(body.file ?? ""),
        src: String(body.src ?? ""),
        files: Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : [],
        ...(body.diffs !== undefined ? { diffs: body.diffs } : {}),
        message: typeof body.message === "string" ? body.message : "Unwrap",
        ...(typeof body.step === "number" ? { step: body.step } : {}),
      };
    },
    async structureEdit(req) {
      const res = await fetchImpl(base + "/api/structure", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.ok ? 500 : res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      const strings = (v: unknown) => (Array.isArray(v) ? v.filter((f): f is string => typeof f === "string") : []);
      return {
        op: body.op === "delete" ? "delete" : "duplicate",
        file: String(body.file ?? ""),
        src: String(body.src ?? req.srcs[0] ?? ""),
        srcs: strings(body.srcs),
        ...(Array.isArray(body.texts) ? { texts: body.texts as DuplicatedText[] } : {}),
        files: strings(body.files),
        ...(body.diffs !== undefined ? { diffs: body.diffs } : {}),
        message: typeof body.message === "string" ? body.message : req.op === "delete" ? "Deleted the element" : "Duplicated the element",
        ...(typeof body.step === "number" ? { step: body.step } : {}),
      };
    },
    async copyElements(req) {
      const res = await fetchImpl(base + "/api/copy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) throw refused(res, body);
      return body.clip as ElementClip;
    },
    async pasteElements(req) {
      const res = await fetchImpl(base + "/api/paste", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) throw refused(res, body);
      return body as unknown as PasteResponse;
    },
    async moveElement(req) {
      const res = await fetchImpl(base + "/api/move", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.ok ? 500 : res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      return {
        file: String(body.file ?? ""),
        src: String(body.src ?? req.src),
        files: Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : [],
        ...(body.diffs !== undefined ? { diffs: body.diffs } : {}),
        message: typeof body.message === "string" ? body.message : "Moved the element",
        ...(typeof body.step === "number" ? { step: body.step } : {}),
      };
    },
    async revertElementInfo(target) {
      const res = await fetchImpl(`${base}/api/revert-element?${new URLSearchParams({ target }).toString()}`);
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      return {
        changed: body.changed === true,
        ...(typeof body.tag === "string" ? { tag: body.tag } : {}),
        ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
        ...(typeof body.error === "string" ? { error: body.error } : {}),
      };
    },
    async revertElement(req) {
      const res = await fetchImpl(base + "/api/revert-element", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        const msg = typeof body.error === "string" ? body.error : `${res.status} ${res.statusText}`.trim();
        throw new ApiError(msg, res.ok ? 500 : res.status, typeof body.reason === "string" ? body.reason : undefined);
      }
      const tag = String(body.tag ?? "element");
      return {
        file: String(body.file ?? ""),
        src: String(body.src ?? req.target),
        files: Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : [],
        ...(body.diffs !== undefined ? { diffs: body.diffs } : {}),
        message: typeof body.message === "string" ? body.message : `Reset <${tag}> to session start`,
        ...(typeof body.step === "number" ? { step: body.step } : {}),
        tag,
      };
    },
  };
}
