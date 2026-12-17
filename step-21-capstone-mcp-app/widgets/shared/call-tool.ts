import type { App } from "@modelcontextprotocol/ext-apps";

// Every call a screen makes goes through the host to the server's /mcp, with the person's own sign-in, so the server
// checks their company and role on each one, as it does for the model. Nothing here decides whose data comes back.

/** A tool's result, as the host hands it to the screen. */
export type ToolResult = Awaited<ReturnType<App["callServerTool"]>>;

/**
 * What a screen gets from a call: the tool's structured content, or the words that explain why not. `answered` is
 * false when no answer came back at all (a timeout, a lost connection, an error the host raised). Then the screen
 * can't know whether the tool ran: an order may have been made anyway.
 */
export type Failure = { ok: false; message: string; answered: boolean };
export type Outcome<T> = { ok: true; data: T } | Failure;

/**
 * Reads a tool's result. The structured content is the tool's checked output (its outputSchema), so it is used as the
 * screen's type. Without it, the tool refused or still waits for a yes, and the first block of its text says so; a
 * block after that one is for the model.
 */
export function readResult<T>(result: ToolResult): Outcome<T> {
  if (result.isError !== true && result.structuredContent !== undefined) {
    return { ok: true, data: result.structuredContent as T };
  }
  const first = result.content.find((block) => block.type === "text");
  return { ok: false, answered: true, message: first?.text || "The server sent nothing back. Ask again in the chat." };
}

/** Calls one of the server's tools through the host. It never throws: a call that fails says that no answer came. */
export async function callTool<T>(app: App, name: string, args: Record<string, unknown>): Promise<Outcome<T>> {
  try {
    return readResult<T>(await app.callServerTool({ name, arguments: args }));
  } catch (error) {
    const words = error instanceof Error ? error.message.trim() : "";
    const message = words === "" ? "No answer came back from the server." : `No answer came back from the server (${words}).`;
    return { ok: false, answered: false, message };
  }
}

/** A failed read in words. Reading again is always safe, so without an answer it says to try again. */
export function readFailure(failure: Failure): string {
  return failure.answered ? failure.message : `${failure.message} Try again, or ask in the chat.`;
}
