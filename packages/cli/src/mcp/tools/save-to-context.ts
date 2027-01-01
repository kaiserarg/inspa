/**
 * MCP tool `save_to_context`: keeps what the designer asks to keep, a note, a link, or something from the chat, as saved
 * context. It is in the Context tab at once and later runs can read it. POSTs `/api/context`, where the same limits and
 * the refusal of passwords and keys apply. Changes no file of the project.
 */
import { TOKEN_HEADER } from "../../guard.js";
import { readServerInfo } from "../../selection-api.js";
import type { McpTool, McpToolResult } from "../types.js";

/** A link's page is read while this waits. */
const WAIT_MS = 60_000;
const text = (t: string, isError = false): McpToolResult => ({ ...(isError ? { isError } : {}), content: [{ type: "text", text: t }] });
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export const tool: McpTool = {
  name: "save_to_context",
  description:
    "Save something to this project's context in Inspa, where the designer sees it and later runs can read it. Use it only when the " +
    "designer asks to save, add or keep something in context. Give one of `text`, `link`, `picture` or `from` with `to`, and call it " +
    "once for each thing. Changes no file of the app.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", description: "What it is, in a few plain words, e.g. `Kickoff call` or `Pricing page reference`. Not needed for a link." },
      text: { type: "string", description: "A note in Markdown, e.g. what was agreed in this chat. For words the designer pasted use `from` and `to`." },
      link: { type: "string", description: "A web address. Inspa reads the page." },
      picture: { type: "string", description: "A picture from the chat, by the name the request gives it, e.g. `t3/0`." },
      message: { type: "string", description: "With `from` and `to`: the message the words are in, e.g. `t3`." },
      from: {
        type: "string",
        description: "The first five to ten words of the pasted text to save, copied exactly. Inspa saves from there to `to`, word for word.",
      },
      to: { type: "string", description: "The last five to ten words of it, copied exactly." },
    },
    additionalProperties: false,
  },
  async run(args, ctx) {
    const title = str(args.title);
    const [note, link, picture, message, from, to] = [args.text, args.link, args.picture, args.message, args.from, args.to].map(str) as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const what = picture
      ? { kind: "picture", picture, name: title }
      : link
        ? { kind: "link", url: link }
        : from && to && message
          ? { kind: "message", message, name: title, from, to }
          : note
            ? { kind: "text", name: title, content: note }
            : null;
    if (!what) return text("Say what to save: `text`, `link`, `picture`, or `message` with `from` and `to`.", true);
    const info = readServerInfo(ctx.root);
    if (!info) return text("Inspa isn't running here, so nothing was saved.", true);
    try {
      const signal = AbortSignal.timeout(WAIT_MS);
      const res = await fetch(new URL("/api/context", info.url), {
        method: "POST",
        headers: { "content-type": "application/json", ...(info.token ? { [TOKEN_HEADER]: info.token } : {}) },
        body: JSON.stringify(what),
        signal: ctx.signal ? AbortSignal.any([signal, ctx.signal]) : signal,
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: { title: string; note?: string }; error?: string };
      if (!res.ok || !body.entry) return text(`It wasn't saved: ${body.error ?? res.statusText}`, true);
      const { entry } = body;
      return text(`Saved "${entry.title}".${entry.note ? ` ${entry.note}` : ""}`);
    } catch {
      return text("Inspa didn't answer, so it may not have been saved. Tell the designer.", true);
    }
  },
};
