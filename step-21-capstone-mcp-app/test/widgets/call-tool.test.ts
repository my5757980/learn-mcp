import type { App } from "@modelcontextprotocol/ext-apps";
import { describe, expect, it } from "vitest";
import { callTool, readFailure, readResult } from "../../widgets/shared/call-tool.ts";

// How a screen reads its own tool calls (widgets/shared/call-tool.ts), in Node. A refusal is an answer, in the tool's own
// words. A call that throws brought no answer, so the screen can't know whether the tool ran (an order may have been
// made), and says so.

/** A stand-in for the host connection: callTool uses nothing of it but callServerTool. */
function host(callServerTool: () => Promise<unknown>): App {
  // Only the one method callTool calls; the cast keeps the test free of a real host.
  return { callServerTool } as unknown as App;
}

describe("a screen's own tool call", () => {
  it("gives the tool's structured content when it answered", async () => {
    const answer = { content: [{ type: "text", text: "2 products." }], structuredContent: { rows: [] } };
    expect(await callTool(host(async () => answer), "show_stock", {})).toEqual({ ok: true, data: { rows: [] } });
  });

  it("gives a refusal in the tool's own words, as an answer", async () => {
    const message = 'No product here is called "ketchup".';
    const answer = { content: [{ type: "text", text: message }], isError: true };
    expect(await callTool(host(async () => answer), "create_purchase_order", {})).toEqual({ ok: false, answered: true, message });
  });

  it("shows the person what a tool wants to know, and leaves out what it says to the model after that", () => {
    const waiting = {
      content: [
        { type: "text" as const, text: "Not done yet: this needs the person's confirmation." },
        { type: "text" as const, text: 'Ask them. Only if they agree, call approve_purchase_order again with confirmation set to "v1.abc.def".' },
      ],
      isError: true,
    };
    expect(readResult(waiting)).toEqual({ ok: false, answered: true, message: "Not done yet: this needs the person's confirmation." });
    expect(readResult({ content: [] })).toMatchObject({ ok: false, message: "The server sent nothing back. Ask again in the chat." });
  });

  it("says no answer came back when the host's call fails, with the words it failed with", async () => {
    const lost = host(async () => {
      throw new Error("MCP error -32001: Request timed out");
    });
    expect(await callTool(lost, "create_purchase_order", {})).toEqual({
      ok: false,
      answered: false,
      message: "No answer came back from the server (MCP error -32001: Request timed out).",
    });
    const silent = host(async () => {
      throw new Error("");
    });
    expect(await callTool(silent, "show_stock", {})).toEqual({
      ok: false,
      answered: false,
      message: "No answer came back from the server.",
    });
  });

  it("tells a screen that only reads to try again when no answer came, and shows a refusal as it is", () => {
    expect(readFailure({ ok: false, answered: false, message: "No answer came back from the server." })).toBe(
      "No answer came back from the server. Try again, or ask in the chat.",
    );
    const refused = "That page marker isn't valid. Call again without a cursor to start from the first page.";
    expect(readFailure({ ok: false, answered: true, message: refused })).toBe(refused);
  });
});
