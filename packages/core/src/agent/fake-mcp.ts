/** One call of a tool of Inspa's MCP server by the FakeAgent, the way a real agent makes it: the server as its own process, over stdio. */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { LookServer } from "@inspa/agents";

/** Starts `server` with only `tool`, calls it once and resolves with what it says. Rejects when the server ends without an answer. */
export function fakeToolCall(server: LookServer, tool: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  const child = spawn(server.command, [...server.args, "--tools", tool], { stdio: ["pipe", "pipe", "ignore"], ...(signal ? { signal } : {}) });
  const send = (message: object) => void child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  return new Promise<string>((resolve, reject) => {
    child.on("error", reject);
    child.stdin.on("error", () => undefined);
    child.on("close", () => reject(new Error(`Inspa's tools stopped before ${tool} answered.`)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const answer = JSON.parse(line) as { id?: number; result?: { content?: Array<{ text?: string }> }; error?: { message: string } };
      if (answer.id === 1) {
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/call", params: { name: tool, arguments: input } });
      } else if (answer.id === 2) {
        resolve(answer.error?.message ?? (answer.result?.content ?? []).map((c) => c.text ?? "").join("\n"));
        child.stdin.end();
      }
    });
    const clientInfo = { name: "fake", version: "0" };
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo } });
  });
}
