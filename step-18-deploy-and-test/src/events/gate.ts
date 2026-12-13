// Step 15: the Mcp-Name check for the events methods (specs/step-15-events/research.md R4; tasks
// T023). The 2026-07-28 transport says a request whose method names something carries that name in
// the Mcp-Name header too, and a server refuses a request whose header and body disagree, so a proxy
// can route on the header alone. The SDK checks this only for its own methods (tools/call,
// prompts/get, resources/read and the tasks methods), not for a custom method such as events/poll
// (found in T023). So this check sits beside the tasks gate, between the /mcp guard and the MCP
// handler: for events/poll, events/stream, events/subscribe and events/unsubscribe, a missing,
// unreadable or different Mcp-Name gets HTTP 400 with -32020 (HeaderMismatch), the SDK's own answer
// to the same fault. It never repeats either value. It reads a clone of the body, so the request goes
// on unchanged, and anything it can't read goes on to the SDK, which applies its own rules.

import { nameFrom, readUpTo } from "../tasks/gate";
import { EVENT_ERRORS } from "./names";

/** The events methods whose params carry a name the header must repeat. events/list has none. */
export const NAMED_METHODS: ReadonlySet<string> = new Set(["events/poll", "events/stream", "events/subscribe", "events/unsubscribe"]);

/** The most the gate reads of a body. A bigger one goes on to the SDK, which has its own limit. */
const MAX_BODY = 64 * 1024;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The HTTP 400 answer for an events request whose Mcp-Name header doesn't repeat its params.name,
 * or null to let the request through untouched. The caller adds the /mcp CORS headers.
 */
export async function refuseNameMismatch(request: Request): Promise<Response | null> {
  const method = request.headers.get("Mcp-Method");
  if (request.method !== "POST" || method === null || !NAMED_METHODS.has(method)) return null;

  let message: unknown;
  try {
    const text = await readUpTo(request.clone(), MAX_BODY);
    if (text === null) return null;
    message = JSON.parse(text);
  } catch {
    return null;
  }
  // The SDK refuses a body whose method isn't the header's, so only these methods are checked here.
  if (!isObject(message) || message.method !== method || !isObject(message.params)) return null;
  // As the SDK does for its own methods: with no name in the body, a missing header is left to the
  // params check, which refuses the call anyway, but a header that can't be read is still refused.
  const bodyName = typeof message.params.name === "string" ? message.params.name : undefined;
  const header = request.headers.get("Mcp-Name");
  const headerName = nameFrom(header);
  let why: string;
  if (header === null) {
    if (bodyName === undefined) return null;
    why = "the Mcp-Name header is missing";
  } else if (headerName === null) {
    why = "the Mcp-Name header can't be read";
  } else if (bodyName !== undefined && headerName !== bodyName) {
    why = "the Mcp-Name header doesn't name params.name";
  } else {
    return null;
  }
  const id = typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code: EVENT_ERRORS.headerMismatch,
        message: `Bad Request: the request headers and body disagree: ${why}.`,
        data: { mismatch: { header: "Mcp-Name", body: "params.name" } },
      },
    },
    { status: 400 },
  );
}
