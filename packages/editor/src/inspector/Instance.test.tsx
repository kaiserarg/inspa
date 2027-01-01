// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createOverlayStore, type ElementRef, OverlayContext } from "../overlay/selection.js";
import { createSessionStore } from "../session.js";
import { EditorContext } from "../stores.js";
import { createViewStore } from "../view.js";
import { InstanceChoice, OwnDot, useInstance } from "./Instance.js";
import { appliesTo, setPick, type InstanceInfo } from "./reach.js";

afterEach(cleanup);

const el = { frameId: "f", src: "src/StatCard.tsx:9:7", sites: ["src/Home.tsx:16:9"], nth: 0, name: "h3", isComponent: false } as unknown as ElementRef;
const info: InstanceInfo = { component: "StatCard", places: 3, pages: ["/"], list: false, overrides: [] };
const overlay = createOverlayStore(createViewStore({}));

async function show(over: Partial<InstanceInfo> = {}) {
  setPick(Math.random().toString());
  const commands = { instanceAt: vi.fn(async () => ({ ...info, ...over })), writeStyle: vi.fn(), resetInstance: vi.fn(async () => undefined) };
  const Panel = () => {
    useInstance(el);
    return (
      <>
        <InstanceChoice el={el} route="/" />
        <OwnDot el={el} prop="font-size" label="Font size" route="/" />
        <OwnDot el={el} prop="color" label="Color" route="/" />
      </>
    );
  };
  render(
    <EditorContext value={{ commands, session: createSessionStore() } as never}>
      <OverlayContext value={overlay}>
        <Panel />
      </OverlayContext>
    </EditorContext>,
  );
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  return commands;
}

it("starts on Component, says how far a change goes, and switches to the instance", async () => {
  const { instanceAt } = await show();
  expect(instanceAt).toHaveBeenCalledWith(el.src, el.sites);
  expect(screen.getByRole("radio", { name: "Component" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByTestId("editor-applies-note").textContent).toBe("Changes Stat card in all 3 places.");
  expect(screen.queryByTestId("editor-own")).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Instance" }));
  expect(screen.getByTestId("editor-applies-note").textContent).toBe("Changes only this Stat card.");
  expect(appliesTo(el).appliesTo).toBe("one");
});

it("offers no choice for a component used once", async () => {
  await show({ places: 1 });
  expect(screen.queryByRole("radio")).toBeNull();
});

it("marks what the instance has for itself, and gives one value or all of them back", async () => {
  const { resetInstance } = await show({ overrides: ["font-size", "padding"] });
  expect(screen.getByTestId("editor-own").textContent).toContain("This one keeps its own");
  expect(screen.queryByTestId("editor-own-color")).toBeNull();
  await act(async () => void fireEvent.click(screen.getByTestId("editor-own-font-size")));
  expect(resetInstance).toHaveBeenLastCalledWith(expect.objectContaining({ src: el.src, sites: el.sites, props: ["font-size"], route: "/" }));
  await act(async () => void fireEvent.click(screen.getByTestId("editor-own-reset")));
  expect(resetInstance).toHaveBeenLastCalledWith(expect.not.objectContaining({ props: expect.anything() }));
  resetInstance.mockRejectedValueOnce(new Error("no"));
  await act(async () => void fireEvent.click(screen.getByTestId("editor-own-reset")));
  expect(screen.getByRole("status").textContent).toBe("Couldn't reset it. Nothing was changed.");
});
