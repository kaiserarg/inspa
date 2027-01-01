/** `save_to_context` against the real context API, with a chat that has a picture and pasted words. */
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createContextApi } from "../../context-api.js";
import { Thread } from "../../thread.js";
import { tool } from "./save-to-context.js";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PASTED = "Ana: The numbers are   too small.\nBen: And the button (the grey one) is hard to find.\nAna: Let's make it green.";

let root: string;
let server: Server;
let chats: Thread;
let changes: number;
beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "inspa-save-"));
  chats = new Thread(root);
  changes = 0;
  const api = createContextApi(root, chats, { onChange: () => changes++ });
  server = createServer((req, res) => void api(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  mkdirSync(path.join(root, ".inspa"), { recursive: true });
  writeFileSync(
    path.join(root, ".inspa/server.json"),
    JSON.stringify({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, port: (server.address() as AddressInfo).port, pid: process.pid }),
  );
});
afterEach(async () => {
  await new Promise((done) => server.close(done));
  rmSync(root, { recursive: true, force: true });
});

const save = async (args: Record<string, unknown>) => {
  const r = await tool.run(args, { root });
  return { failed: !!r.isError, said: (r.content[0] as { text: string }).text };
};
const kept = (name: string) => path.join(root, ".inspa/context", name);

it("saves a note, a picture of the chat and pasted words, and says that the list changed", async () => {
  const m = chats.start({
    prompt: `Save this and make it green:\n${PASTED}\nThanks`,
    selection: { src: "a.tsx:1" },
    images: [{ mediaType: "image/png", data: PNG, name: "image.png" }],
  });
  const later = chats.start({ prompt: "and that picture", selection: { src: "a.tsx:1" } });
  expect(chats.saves(m.id)).toEqual({ message: m.id, pictures: [{ id: `${m.id}/0`, name: "image.png" }] });
  expect(chats.saves(later.id).pictures).toEqual([{ id: `${m.id}/0`, name: "image.png", earlier: true }]);

  expect(await save({ title: "What we agreed", text: "The button is green." })).toEqual({
    failed: false,
    said: 'Saved "What we agreed".',
  });
  expect(await save({ title: "Pricing page", picture: `${m.id}/0` })).toMatchObject({ failed: false });
  expect(readFileSync(kept("Pricing page.png")).toString("base64")).toBe(PNG);
  // The agent writes the first and last words with its own spaces; what is saved is the message's.
  expect(await save({ title: "Call", message: m.id, from: "Ana: The numbers are too", to: "make it green." })).toMatchObject({ failed: false });
  expect(readFileSync(kept("Call.transcript.md"), "utf8")).toBe(PASTED);
  expect(changes).toBe(3);
});

it("says why something wasn't saved", async () => {
  const m = chats.start({ prompt: PASTED, selection: { src: "a.tsx:1" } });
  expect(await save({})).toMatchObject({ failed: true });
  expect((await save({ title: "x", picture: `${m.id}/4` })).said).toMatch(/That picture was removed/);
  expect((await save({ title: "x", message: m.id, from: "Ana: The", to: "words nobody said" })).said).toMatch(/aren't in the message/);
  expect((await save({ title: "x", text: `key: ${"ghp_"}${"a1B2".repeat(9)}` })).failed).toBe(true);
  expect(changes).toBe(0);
});
