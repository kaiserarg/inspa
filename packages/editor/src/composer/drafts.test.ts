import { describe, expect, it } from "vitest";
import { createDraftKeeper, keepBox, NOT_KEPT, type DraftsHost, type KeptDraft } from "./drafts.js";
import { createComposerStore } from "./store.js";

/** What the server would hold: the data of an attachment stays when a write leaves it out. */
function host(kept: Record<string, KeptDraft> = {}) {
  const writes: Array<[string, KeptDraft | null]> = [];
  const io: DraftsHost = {
    read: async () => structuredClone(kept),
    write: async (key, draft) => {
      writes.push([key, draft]);
      if (!draft) return void delete kept[key];
      const had = kept[key]?.attachments ?? [];
      kept[key] = { ...draft, attachments: draft.attachments.map((a) => ({ data: had.find((h) => h.id === a.id)?.data, ...a })) };
    },
  };
  return { io, kept, writes };
}

const picture = { id: "p", name: "shot.png", status: "attached" as const, mediaType: "image/png", data: "AAAA" };
const mention = { kind: "token" as const, id: "accent", label: "accent" };

/** A window: its keeper, and a message box on chat `key`. */
async function page(io: DraftsHost, key = "a") {
  const keeper = createDraftKeeper(io, 0);
  const box = createComposerStore();
  const drafts = keepBox(box, keeper);
  drafts.show(key, false);
  await keeper.ready;
  await Promise.resolve();
  return { keeper, box, drafts };
}

describe("unsent messages", () => {
  it("come back with their words, picks and pictures, and go once sent", async () => {
    const h = host();
    const first = await page(h.io);
    first.box.getState().setText("Make it bigger");
    first.box.getState().addMention(mention);
    first.box.getState().addAttachment(picture);
    await first.keeper.flush();
    const again = await page(h.io);
    const s = again.box.getState();
    expect([s.text, s.mentions]).toEqual(["Make it bigger", [mention]]);
    expect(s.attachments).toEqual([{ ...picture, src: "data:image/png;base64,AAAA" }]);
    // The picture isn't sent again with the next word.
    s.setText("Make it bigger.");
    await again.keeper.flush();
    expect(h.writes.at(-1)?.[1]?.attachments[0]?.data).toBeUndefined();
    expect(h.kept.a?.attachments[0]?.data).toBe("AAAA");
    again.box.getState().sent("Make it bigger.");
    await again.keeper.flush();
    expect(h.kept).toEqual({});
    expect((await page(h.io)).box.getState().text).toBe("");
  });

  it("names a file that wasn't read or saved yet", async () => {
    const h = host();
    const first = await page(h.io);
    first.box.getState().addAttachment({ id: "u", name: "big.png", status: "uploading" });
    first.box.getState().addAttachment({ id: "s", name: "notes.pdf", status: "uploading", saving: true });
    await first.keeper.flush();
    const s = (await page(h.io)).box.getState();
    expect(s.attachments.map((a) => [a.name, a.status, a.error])).toEqual([
      ["big.png", "failed", NOT_KEPT],
      ["notes.pdf", "failed", NOT_KEPT],
    ]);
  });

  it("stay with their own chat, and follow a new chat to its id", async () => {
    const h = host();
    const { box, drafts, keeper } = await page(h.io, "new:original");
    box.getState().setText("one");
    drafts.show("chat-b", false);
    expect(box.getState().text).toBe("");
    box.getState().setText("two");
    drafts.show("new:original", false);
    expect(box.getState().text).toBe("one");
    drafts.show("chat-c", true);
    expect(box.getState().text).toBe("one");
    await keeper.flush();
    expect(Object.fromEntries(Object.entries(h.kept).map(([k, d]) => [k, d.text]))).toEqual({ "chat-b": "two", "chat-c": "one" });
  });

  it("typed in a new chat that has no name yet is that chat's, not the one's that was open", async () => {
    const h = host();
    const { box, drafts, keeper } = await page(h.io, "chat-a");
    box.getState().setText("of a");
    drafts.unnamed();
    expect(box.getState().text).toBe("");
    box.getState().setText("of the new one");
    drafts.unnamed();
    drafts.show("new:blue", false);
    expect(box.getState().text).toBe("of the new one");
    await keeper.flush();
    expect(Object.fromEntries(Object.entries(h.kept).map(([k, d]) => [k, d.text]))).toEqual({ "chat-a": "of a", "new:blue": "of the new one" });
  });

  it("doesn't lose what is kept when a design gets its name", async () => {
    const h = host({
      "new:blue": { text: "kept", mentions: [], skill: null, comments: null, target: null, targetCleared: false, attachments: [] },
    });
    const { box, drafts } = await page(h.io, "new:original");
    drafts.show("new:blue", true);
    expect(box.getState().text).toBe("kept");
  });

  it("joins what was typed before the kept draft arrived", async () => {
    const h = host({
      a: { text: "kept", mentions: [mention], skill: null, comments: null, target: null, targetCleared: false, attachments: [] },
    });
    const keeper = createDraftKeeper(h.io, 0);
    const box = createComposerStore();
    keepBox(box, keeper).show("a", false);
    box.getState().setText("typed");
    await keeper.ready;
    await Promise.resolve();
    expect([box.getState().text, box.getState().mentions]).toEqual(["kept\ntyped", [mention]]);
  });
});
