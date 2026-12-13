import { type App, useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import type { ToolResult } from "./call-tool";

/** What a screen knows about the tool call that opened it. */
export interface Screen {
  /** The connection to the host, or null until it is made. */
  app: App | null;
  /** The arguments the model called the tool with: a screen repeats them when it asks for more. */
  input: Record<string, unknown> | undefined;
  /** The tool's latest result, or undefined until the host sends it. */
  result: ToolResult | undefined;
  /** Why the screen couldn't connect to the host, when it couldn't. */
  error: Error | null;
  /** True when the host stopped the model's call (the person pressed stop), so no result will come. */
  cancelled: boolean;
}

/** What a screen says in place of "Loading…" when the model's call was stopped. */
export const STOPPED = "The call was stopped before it finished. Ask again in the chat.";

/**
 * Connects a screen to the host with the standard MCP Apps API only (no client-specific calls), and
 * keeps the tool's input and result. useApp makes the connection itself; the listeners are added in
 * onAppCreated, before it connects, so the first result can't arrive unheard. A stopped call sends
 * toolcancelled instead of a result, so the screen stops waiting. useHostStyles applies
 * the host's colours, fonts and light or dark theme (research R10).
 */
export function useScreen(name: string): Screen {
  const [input, setInput] = useState<Record<string, unknown>>();
  const [result, setResult] = useState<ToolResult>();
  const [cancelled, setCancelled] = useState(false);
  const { app, error } = useApp({
    appInfo: { name, version: "1.0.0" },
    capabilities: {},
    onAppCreated: (created) => {
      created.addEventListener("toolinput", (params) => setInput(params.arguments ?? {}));
      created.addEventListener("toolresult", (params) => setResult(params));
      created.addEventListener("toolcancelled", () => setCancelled(true));
    },
  });
  useHostStyles(app, app?.getHostContext());
  return { app, input, result, error, cancelled };
}
