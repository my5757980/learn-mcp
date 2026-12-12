// Step 14: -32021 for a 2026-07-28 call of generate_sales_report from a client that didn't declare
// Tasks (specs/step-14-tasks/research.md R4; contracts/tasks-extension.md "The gate"). The extension
// says such a call must get this JSON-RPC error, and McpServer can only answer a tool call with a
// result, so the check sits between the /mcp guard and the MCP handler, as the SDK's own capability
// checks sit before dispatch. It reads a clone of the body, so the request goes on unchanged, and
// anything it can't read goes on to the SDK, which applies its own rules. A 2025 request carries no
// Mcp-Method header and no declarations: the tool itself answers it with the same words.

import { MissingRequiredClientCapabilityError } from "@modelcontextprotocol/server";
import { declaresTasks } from "./declared";
import { GENERATE_TOOL, NEEDS_TASKS, TASKS_EXTENSION } from "./names";

/** The most the gate reads of a body. A bigger one goes on to the SDK, which has its own limit. */
const MAX_BODY = 64 * 1024;

/** The `=?base64?…?=` form of a header value. */
const BASE64_FORM = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The Mcp-Name header as text: plain, or decoded from its base64 form; null if it can't be read.
 * Step 15's events gate reads it the same way (src/events/gate.ts).
 */
export function nameFrom(header: string | null): string | null {
  if (header === null) return null;
  const encoded = BASE64_FORM.exec(header);
  if (encoded === null) return header;
  try {
    const bytes = Uint8Array.from(atob(encoded[1] ?? ""), (character) => character.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/** A body as text, or null once it passes `limit` bytes. Step 15's events gate uses it too. */
export async function readUpTo(request: Request, limit: number): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

/**
 * The HTTP 400 answer for a 2026-07-28 call of generate_sales_report whose request didn't declare
 * Tasks, or null to let the request through untouched. The caller adds the /mcp CORS headers.
 */
export async function refuseWithoutTasks(request: Request): Promise<Response | null> {
  if (request.method !== "POST" || request.headers.get("Mcp-Method") !== "tools/call") return null;
  if (nameFrom(request.headers.get("Mcp-Name")) !== GENERATE_TOOL) return null;

  let message: unknown;
  try {
    const text = await readUpTo(request.clone(), MAX_BODY);
    if (text === null) return null;
    message = JSON.parse(text);
  } catch {
    return null;
  }
  // The SDK refuses a body whose tool isn't the header's, so only a call of this tool is answered here.
  if (!isObject(message) || message.method !== "tools/call" || !isObject(message.params)) return null;
  if (message.params.name !== GENERATE_TOOL || declaresTasks(message.params._meta)) return null;

  const error = new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } }, NEEDS_TASKS);
  const id = typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
  return Response.json({ jsonrpc: "2.0", id, error: { code: error.code, message: error.message, data: error.data } }, { status: 400 });
}
