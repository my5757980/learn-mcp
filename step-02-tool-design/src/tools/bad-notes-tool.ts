// ⚠️ DELIBERATELY BAD. Kept only to compare against create_note in tool-design-comparison.md.
// It is never registered: src/server.ts does not import this file, so no client ever sees it,
// and it can't confuse the tool-choice tests. test/bad-vs-good.test.ts checks both points.
import { env } from "cloudflare:workers";
import { z } from "zod";

// Loose on purpose: vague field names, no limits, no enum, no date format, no descriptions.
// Every one of these lets a wrong call through, where create_note would catch it.
export const BadAddInput = z.object({
  name: z.string(),
  info: z.string(),
  type: z.string().optional(),
  date: z.string().optional(),
});

export const badAddTool = {
  // A vague name: add what, and where? It shares no word with "note", "customer" or "account",
  // so a client that searches tools by the user's words never finds it.
  name: "add",
  // No title, no description, no annotations and no output schema: the model and the host are
  // told nothing, so hosts must assume the worst about what it does.
  config: { inputSchema: BadAddInput },
  async handler(args: z.infer<typeof BadAddInput>) {
    try {
      await env.NOTES.put(`bad:${crypto.randomUUID()}`, JSON.stringify(args));
      // A bare "ok": no ID, so the model can't show, find or delete what it just saved.
      return { content: [{ type: "text" as const, text: "ok" }] };
    } catch {
      // An opaque failure: the model learns nothing it can act on.
      throw new Error("failed");
    }
  },
};
