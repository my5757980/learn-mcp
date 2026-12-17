import type { App } from "@modelcontextprotocol/ext-apps";
import type { Line } from "./Status";

// What a screen can say to the chat around it, with the standard MCP Apps calls only.

/**
 * Says something in the chat as the person, who pressed a button for it. The model answers as if they had typed it.
 * That is how a screen asks for what needs a confirmation, such as an approval: the chat asks for it there. When the
 * host takes no messages, the line says what to type.
 */
export async function say(app: App, text: string): Promise<Line> {
  if (app.getHostCapabilities()?.message !== undefined) {
    try {
      const sent = await app.sendMessage({ role: "user", content: [{ type: "text", text }] });
      if (sent.isError !== true) return { message: "Asked in the chat.", tone: "success" };
    } catch {
      // Not sent. The line below says what to do instead.
    }
  }
  return { message: `Type this in the chat: ${text}`, tone: "info" };
}

/**
 * Lets the model know what was done on the screen, without a message that anybody sees. A host may not offer it, and
 * it may fail: nothing is lost, because the model finds the same when it looks at the order.
 */
export async function tellModel(app: App, text: string): Promise<void> {
  if (app.getHostCapabilities()?.updateModelContext === undefined) return;
  try {
    await app.updateModelContext({ content: [{ type: "text", text }] });
  } catch {
    // What was done is saved either way.
  }
}

/** Opens a link in the person's browser. False when the host didn't open it. */
export async function openLink(app: App, url: string): Promise<boolean> {
  try {
    return (await app.openLink({ url })).isError !== true;
  } catch {
    return false;
  }
}
