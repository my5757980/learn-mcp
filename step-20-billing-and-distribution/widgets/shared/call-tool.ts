import type { App } from "@modelcontextprotocol/ext-apps";

// Every call a screen makes goes through the host to the server's /mcp, with the person's own
// sign-in, so the server checks their company and role on each one as it does for the model
// (research R6). Nothing here decides which company's data comes back.

/** A tool's result, as the host hands it to the screen. */
export type ToolResult = Awaited<ReturnType<App["callServerTool"]>>;

/**
 * What a screen gets from a call: the tool's structured content, or the words that explain why not.
 * answered is false when no answer came back at all (a timeout, a lost connection, an error the host
 * raised), so the screen can't know whether the tool ran: an order may have been saved anyway.
 */
export type Failure = { ok: false; message: string; answered: boolean };
export type Outcome<T> = { ok: true; data: T } | Failure;

/** The result's text, which every tool returns beside its structured content. */
export function textOf(result: ToolResult): string {
  return result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

/**
 * Reads a tool result. A tool's refusal (a wrong argument, a customer the company doesn't have) comes
 * back with isError and the tool's own words, which the screen shows as they are. The structured content
 * is the tool's checked output (its outputSchema), so it is used as the screen's type.
 */
export function readResult<T>(result: ToolResult): Outcome<T> {
  if (result.isError === true || result.structuredContent === undefined) {
    return { ok: false, answered: true, message: textOf(result) || "The server sent nothing back. Ask again in the chat." };
  }
  return { ok: true, data: result.structuredContent as T };
}

/**
 * Calls one of the server's tools through the host, and never throws. A call that throws brought no
 * answer: it says so, with the words it failed with when there are any (a removed member's refusal
 * can arrive this way, as an error rather than a tool result).
 */
export async function callTool<T>(app: App, name: string, args: Record<string, unknown>): Promise<Outcome<T>> {
  try {
    return readResult<T>(await app.callServerTool({ name, arguments: args }));
  } catch (error) {
    const words = error instanceof Error ? error.message.trim() : "";
    const message = words === "" ? "No answer came back from the server." : `No answer came back from the server (${words}).`;
    return { ok: false, answered: false, message };
  }
}

/** A failed read's status line: reading again is always safe, so it says to try again when no answer came. */
export function readFailure(failure: Failure): string {
  return failure.answered ? failure.message : `${failure.message} Try again, or ask in the chat.`;
}
