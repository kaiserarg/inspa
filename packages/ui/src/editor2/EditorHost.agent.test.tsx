// Another agent picked in the message box: the session, where the editor reads the agent's name, hears of it too.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createSessionStore } from "@inspa/editor";
import { afterEach, expect, it, vi } from "vitest";
import type { InspaApi } from "../api.js";
import { EditorHost } from "./EditorHost.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("tells the session which agent is in use, on opening and after a switch", async () => {
  let inUse = "claude";
  const accounts = () =>
    Response.json({
      accounts: [
        { id: "claude", name: "Claude Code", inUse: inUse === "claude", state: "ready", detail: "" },
        { id: "codex", name: "Codex", inUse: inUse === "openai", state: "ready", detail: "" },
      ],
    });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/launcher/setup/accounts/use") inUse = "openai";
      return path.startsWith("/api/launcher/setup/accounts") ? accounts() : Response.json({}, { status: 404 });
    }),
  );
  const api = {
    getConfig: async () => ({ appUrl: "http://localhost:5173", project: "Ledgerly", root: "/work/ledgerly" }),
    getSession: async () => null,
    getSetup: async () => ({ agent: inUse, signIn: { signedIn: true }, browser: { state: "ready" } }),
  } as unknown as InspaApi;
  const store = createSessionStore();
  render(<EditorHost api={api} go={vi.fn()} store={store} search="?editor=2" />);
  await waitFor(() => expect(store.getState().facts.agent).toBe("claude"));
  fireEvent.click(await screen.findByTestId("composer-agent"));
  fireEvent.click(await screen.findByTestId("composer-agent-codex"));
  await waitFor(() => expect(store.getState().facts.agent).toBe("openai"));
});
