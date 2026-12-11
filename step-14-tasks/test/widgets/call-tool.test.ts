import type { App } from "@modelcontextprotocol/ext-apps";
import { describe, expect, it } from "vitest";
import { callTool, readFailure } from "../../widgets/shared/call-tool.ts";

// How a screen reads its own tool calls (widgets/shared/call-tool.ts), in Node. A refusal is an
// answer, in the tool's own words; a call that throws brought no answer, so the screen can't know
// whether the tool ran (an order may have been saved), and says so.

/** A stand-in for the host connection: callTool uses nothing of it but callServerTool. */
function host(callServerTool: () => Promise<unknown>): App {
  // Only the one method callTool calls; the cast keeps the test free of a real host.
  return { callServerTool } as unknown as App;
}

describe("a screen's own tool call", () => {
  it("gives the tool's structured content when it answered", async () => {
    const answer = { content: [{ type: "text", text: "2 orders." }], structuredContent: { orders: [] } };
    expect(await callTool(host(async () => answer), "list_orders", {})).toEqual({ ok: true, data: { orders: [] } });
  });

  it("gives a refusal in the tool's own words, as an answer", async () => {
    const message = "Customer 9 isn't one of this company's customers.";
    const answer = { content: [{ type: "text", text: message }], isError: true };
    expect(await callTool(host(async () => answer), "create_order", {})).toEqual({ ok: false, answered: true, message });
  });

  it("says no answer came back when the host's call fails, with the words it failed with", async () => {
    const lost = host(async () => {
      throw new Error("MCP error -32001: Request timed out");
    });
    expect(await callTool(lost, "create_order", {})).toEqual({
      ok: false,
      answered: false,
      message: "No answer came back from the server (MCP error -32001: Request timed out).",
    });
    const silent = host(async () => {
      throw new Error("");
    });
    expect(await callTool(silent, "list_orders", {})).toEqual({
      ok: false,
      answered: false,
      message: "No answer came back from the server.",
    });
  });

  it("tells a screen that only reads to try again when no answer came, and shows a refusal as it is", () => {
    expect(readFailure({ ok: false, answered: false, message: "No answer came back from the server." })).toBe(
      "No answer came back from the server. Try again, or ask in the chat.",
    );
    expect(readFailure({ ok: false, answered: true, message: "page_size must be from 1 to 50." })).toBe(
      "page_size must be from 1 to 50.",
    );
  });
});
