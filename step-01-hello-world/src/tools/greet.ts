import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const NAME_REQUIRED = 'A name is required, for example "Ayesha".';

// One Zod schema gives the TypeScript type, the runtime check and the JSON Schema the model sees.
// Each rule has its own message, so a model (or a person) knows exactly how to fix a bad call.
export const GreetInput = z.object({
  name: z
    .string({
      error: (issue) => (issue.input === undefined ? NAME_REQUIRED : "The name must be text."),
    })
    .min(1, { error: NAME_REQUIRED })
    .max(100, { error: "The name must be 100 characters or fewer." })
    // An empty name is already reported by min(1), so this only catches names made of spaces.
    .refine((name) => name.length === 0 || name.trim().length > 0, {
      error: "The name can't be only spaces.",
    })
    .describe('The person\'s name, exactly as they want it written, for example "Ayesha".'),
});

export const GreetOutput = z.object({
  name: z.string().describe("The name exactly as received."),
  greeting: z.string().describe("A friendly greeting that contains the name."),
});

/** Registers the `greet` tool on a server. Called by createServer() for every request. */
export function registerGreet(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Greets a person by name. Use when the user asks to be greeted, says hello, or gives " +
        "their name and wants a welcome. Returns a friendly greeting that contains the name " +
        "exactly as given.",
      inputSchema: GreetInput,
      outputSchema: GreetOutput,
      annotations: {
        title: "Greet someone",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      // The name is used exactly as given (no trimming), so every script and emoji survives.
      const greeting = `Hello, ${name}! Welcome to Stockroom.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { name, greeting },
      };
    },
  );
}
