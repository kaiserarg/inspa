import { describe, expect, it } from "vitest";
import { saveRequest } from "./saveRequest.js";

const CALL = "Ana: The numbers are too small.\nBen: And the button is hard to find.\nAna: Let's make it green.";

describe("saveRequest", () => {
  it.each([
    "save this to context",
    "Save these to my context.",
    "please add these two pictures to the context",
    "Can you save these files and the notes in context?",
    "keep this as context",
    "put it in the context tab please",
    "save to context",
    "upload these screenshots to the project's context",
    "ok, add all of these to context, thanks",
  ])("%s", (said) => expect(saveRequest(said)).toMatchObject({ links: [], text: "" }));

  it.each([
    "save this",
    "make the header like this",
    "save these to context and make the header like this",
    "save what we agreed to context",
    "save these to context\nthen make the header bigger",
    "make the header bigger\nsave this to context",
    `save this to context\n${CALL}\nThen build the page they talk about.`,
    "Use the saved context to build a page",
    "add a page about context",
    "",
  ])("leaves this to the AI: %s", (said) => expect(saveRequest(said)).toBeNull());

  it("takes the pasted words, before or after the request", () => {
    expect(saveRequest(`Save this call to context:\n\n${CALL}`)?.text).toBe(CALL);
    expect(saveRequest(`${CALL}\n\nsave this to context`)?.text).toBe(CALL);
    expect(saveRequest("Save this to context: we ship on Friday")?.text).toBe("we ship on Friday");
  });

  it("takes links, and leaves an address inside pasted words where it is", () => {
    expect(saveRequest("save https://example.com/pricing to context")).toEqual({ links: ["https://example.com/pricing"], text: "" });
    expect(saveRequest("https://a.com/x\nhttps://b.com\nadd these links to context")?.links).toEqual(["https://a.com/x", "https://b.com"]);
    expect(saveRequest(`save this to context\n${CALL} See https://a.com`)).toEqual({ links: [], text: `${CALL} See https://a.com` });
  });

  it.each(["save this to context for the whole project", "save this to the project's context", "save this to context for this design"])("%s", (said) =>
    expect(saveRequest(said)).toMatchObject({ links: [], text: "" }),
  );
});
