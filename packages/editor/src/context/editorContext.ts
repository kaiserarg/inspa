/** Context from the chat: files a message can't carry, a chat or a sent picture kept for later, and naming a piece. */
import { compose } from "../composer/compose.js";
import type { Mention } from "../composer/mentions.js";
import { useCommands, useSession } from "../stores.js";
import type { Attachment, ComposerStore } from "../composer/store.js";
import { toast } from "../surfaces/toasts.js";
import { readContext, said, saveFiles, savedWords, useContextOf, type ContextCommands, type ContextItem, type ContextList } from "./context.js";
import type { SaveRequest } from "./saveRequest.js";

/** The open project's, read again when another design opens. */
export const useContextList = (): ContextList =>
  useContextOf(
    useCommands().context,
    useSession((s) => s.designs?.open),
  );

/** A saved piece in the @ list and as a chip on a message: its run is told to read it. */
export const contextMention = (i: ContextItem): Mention => ({ kind: "context", id: i.title, label: i.title });
export const mentionContext = (i: ContextItem) => void compose({ mentions: [contextMention(i)] });

let count = 0;

/** Files attached in the message box that a message can't carry: a chip each at once, saved to context, and that goes with the message. */
export async function saveAttached(cmd: ContextCommands, files: readonly File[], store: ComposerStore): Promise<void> {
  const st = store.getState;
  const all = files.map((file) => ({ file, id: `ctx-${++count}` }));
  for (const { file, id } of all) st().addAttachment({ id, name: file.name, status: "uploading", saving: true });
  const kept: ContextItem[] = [];
  for (const { file, id } of all) {
    const { saved, failed } = await saveFiles(cmd, [file]);
    kept.push(...saved);
    // Taken off the message, or the message was cleared, while it was being saved.
    if (!st().attachments.some((a) => a.id === id)) continue;
    if (failed) {
      st().patchAttachment(id, { status: "failed", error: failed });
      continue;
    }
    st().removeAttachment(id);
    for (const i of saved) st().addMention(contextMention(i));
  }
  if (kept.length) toast(savedWords(kept));
}

/** The same for files dropped on a page, from outside the message box. */
export async function saveForMessage(cmd: ContextCommands, files: readonly File[]): Promise<void> {
  const { saved, failed } = await saveFiles(cmd, files);
  if (saved.length) {
    toast(savedWords(saved));
    compose({ mentions: saved.map(contextMention) });
  }
  if (failed) toast(failed);
}

/** A message's picture as a file. A pasted one is always called `image.png`, which says nothing in a list. */
async function pictureFile(a: Attachment): Promise<File> {
  const blob = await (await fetch(`data:${a.mediaType};base64,${a.data}`)).blob();
  return new File([blob], /^image\.\w+$/i.test(a.name) ? `Reference picture.${a.mediaType!.split("/")[1]}` : a.name, { type: a.mediaType! });
}

/** Saves what a message asked to keep; true when all of it is saved. `attached` is saved already. `show` opens the list. */
export async function saveAsked(
  cmd: ContextCommands,
  asked: SaveRequest,
  pictures: readonly Attachment[],
  attached: readonly string[],
  show: () => void,
): Promise<boolean> {
  const saved: ContextItem[] = [];
  try {
    if (attached.length) saved.push(...(await cmd.list()).entries.filter((i) => attached.includes(i.title)));
    const files = await saveFiles(cmd, await Promise.all(pictures.map(pictureFile)));
    saved.push(...files.saved);
    if (files.failed) throw new Error(files.failed);
    for (const url of asked.links) saved.push(await cmd.add({ kind: "link", url }));
    if (asked.text) saved.push(await cmd.add({ kind: "text", name: "", content: asked.text }));
  } catch (e) {
    toast(said(e));
  }
  await readContext(cmd);
  const whole = saved.length >= attached.length + pictures.length + asked.links.length + (asked.text ? 1 : 0);
  if (whole && saved.length) toast(savedWords(saved), { action: { label: "Show", run: show } });
  return whole;
}

/** What was said in a chat, for every design: a later one can build on it. */
export async function keepChat(cmd: ContextCommands, chat: string): Promise<void> {
  await cmd.add({ kind: "chat", chat }).then(
    (item) => toast(savedWords([item])),
    (e: unknown) => toast(said(e)),
  );
  await readContext(cmd);
}

/** A picture that was sent with one message, for the ones after it too. */
export async function keepPicture(cmd: ContextCommands, url: string, name: string | undefined): Promise<void> {
  try {
    const blob = await (await fetch(url)).blob();
    const { saved, failed } = await saveFiles(cmd, [new File([blob], name ?? `Reference picture.${blob.type.split("/")[1]}`, { type: blob.type })]);
    toast(saved.length ? savedWords(saved) : failed!);
  } catch (e) {
    toast(said(e));
  }
}
