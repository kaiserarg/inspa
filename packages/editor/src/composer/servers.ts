/** The MCP servers of the chat, as the message box offers them. */
import { useEffect, useState } from "react";
import { createExtrasApi, type McpServer } from "../extras/extrasApi.js";
import type { Mention } from "./mentions.js";

export const serverMention = (s: McpServer): Mention => ({ kind: "mcp", id: s.id, label: s.name });

/** Read again each time `on` turns true: one may have been added since. Null until the first answer. */
export function useServers(on: boolean): readonly McpServer[] | null {
  const [servers, setServers] = useState<readonly McpServer[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    createExtrasApi()
      .servers()
      .then(
        (all) => live && setServers(Array.isArray(all) ? all : []),
        () => live && setServers((was) => was ?? []),
      );
    return () => {
      live = false;
    };
  }, [on]);
  return servers;
}
