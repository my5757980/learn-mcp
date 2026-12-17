import type { App } from "@modelcontextprotocol/ext-apps";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { readResult } from "./call-tool";
import { type Line, Status } from "./Status";

/** A screen's connection to the chat, and what it shows. */
export interface Screen<View> {
  /** The connection to the host, or null until it is made. */
  app: App | null;
  /** What the tool answered, or undefined until it did. */
  view: View | undefined;
  /** Shows a newer answer, such as the one to a call that the screen made. */
  setView: (view: View) => void;
  /** Why there is nothing to show yet. */
  waiting: Line;
}

/**
 * Connects a screen to the host with the standard MCP Apps API, and keeps what the tool answered. The listeners are
 * added before it connects, so the first result can't arrive unheard. useHostStyles applies the host's colours, fonts
 * and light or dark theme.
 */
export function useScreen<View>(name: string, loading: string): Screen<View> {
  const [view, setView] = useState<View>();
  const [waiting, setWaiting] = useState<Line>({ message: loading, tone: "info" });
  const { app, error } = useApp({
    appInfo: { name, version: "1.0.0" },
    capabilities: {},
    onAppCreated: (created) => {
      created.addEventListener("toolresult", (result) => {
        const outcome = readResult<View>(result);
        if (outcome.ok) setView(outcome.data);
        else setWaiting({ message: outcome.message, tone: "info" });
      });
      // The person stopped the model's call, so no result will come.
      created.addEventListener("toolcancelled", () =>
        setWaiting({ message: "The call was stopped before it finished. Ask again in the chat.", tone: "info" }),
      );
    },
  });
  useHostStyles(app, app?.getHostContext());
  if (error !== null) {
    return { app, view, setView, waiting: { message: "This screen couldn't connect. The answer in the chat says the same.", tone: "error" } };
  }
  return { app, view, setView, waiting };
}

/** The screen while there is nothing to show: the one line that says why. */
export function Waiting({ line }: { line: Line }) {
  return (
    <main className="screen">
      <Status line={line} />
    </main>
  );
}
