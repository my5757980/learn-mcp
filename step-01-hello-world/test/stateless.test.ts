import { describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";

// Zero-padded, so every name has the same length and no name contains another
// (unpadded, "user-1" would be a substring of "user-10").
const names = Array.from({ length: 20 }, (_, i) => `user-${String(i + 1).padStart(2, "0")}`);

describe("stateless server", () => {
  // Both eras, because Claude and ChatGPT may connect with either one.
  it.each(["modern", "legacy"] as const)(
    "gives each of 20 concurrent greet calls its own name back (%s client)",
    async (era) => {
      const client = await connectClient(era);
      try {
        // All 20 requests are in flight at once, each with a different name.
        const results = await Promise.all(
          names.map((name) => client.callTool({ name: "greet", arguments: { name } })),
        );

        results.forEach((result, i) => {
          const expected = `Hello, ${names[i]}! Welcome to Stockroom.`;
          const first = result.content[0];
          expect(result.isError).toBeFalsy();
          expect(result.structuredContent).toEqual({ name: names[i], greeting: expected });
          expect(first?.type === "text" ? first.text : "").toBe(expected);
        });
      } finally {
        await client.close();
      }
    },
  );
});
