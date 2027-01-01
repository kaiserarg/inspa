import { describe, expect, it } from "vitest";
import { asksToAdd } from "./hostComposer.js";

describe("asksToAdd", () => {
  it.each([
    "make it real",
    "Make this prototype real",
    "ok, add it to my app",
    "Can you add this to the app please?",
    "turn this into a real page",
    "put the prototype in the real app",
    "Great, make this real in the app now!",
    "implement this in the app",
    "add it",
  ])("%s", (text) => expect(asksToAdd(text)).toBe(true));
  it.each([
    "make it bigger",
    "make it real big",
    "build it",
    "add it to the header",
    "make it look like the real app",
    "add a button that adds it to my app",
    "make it real, and change the title to Billing",
  ])("not: %s", (text) => expect(asksToAdd(text)).toBe(false));
});
